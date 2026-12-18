// Quote form → Wix Forms.
//
// The markup in every-door-direct-mail/index.html is authored for the page's design; every control's `name` is
// a field `target` from the live "Direct Mail Quote Request" form in Wix (wix/wix-forms.config.js).
// On submit this reads the LIVE schema, validates against it, and creates the submission with an
// anonymous visitor token from the site's public client id. Wix then stores the submission, creates
// or updates the contact, and runs any automations set up for that form. No backend is involved.
//
// The rules below are a plain-DOM port of `validateField` / `mapSubmissionErrors` from the Wix
// headless forms hook: every check comes from the schema (required, length, pattern, format),
// never from a field's name.

import { getForm, normalizePhone } from "./wix/wix-forms.js";
import { toSubmissionValues, createSubmission, submissionViolations } from "./wix/wix-forms-submissions.js";
import { orderedInputs, targetOf, labelOf, isRequired, isMulti, validationOf } from "./wix/wix-form-schema-utils.js";
import { WIX_FORMS } from "./wix/wix-forms.config.js";

const formEl = document.querySelector("form[data-wix-form]");
if (formEl) init(formEl);

function init(form) {
  const config = WIX_FORMS[form.dataset.wixForm];
  if (!config) return;

  // Our messages, not the browser's bubbles. Native attributes still drive keyboards and autofill.
  form.noValidate = true;

  let schemaPromise = null;
  const loadSchema = () => {
    if (!schemaPromise) {
      schemaPromise = getForm(config.formId).then(orderedInputs).catch((err) => {
        schemaPromise = null; // let the next attempt retry
        throw err;
      });
    }
    return schemaPromise;
  };
  // Fetch the schema as soon as someone starts on the form, so submit is quick.
  form.addEventListener("focusin", () => { loadSchema().catch(() => {}); }, { once: true });

  const flagged = new Set();
  const button = form.querySelector('button[type="submit"]');
  const buttonText = button.textContent;

  // Pressing the submit button blurs the field before the click lands. A message appearing on that
  // blur pushes the button down mid-click and the click misses it, so the submit check handles it.
  let pressingSubmit = false;
  button?.addEventListener("pointerdown", () => {
    pressingSubmit = true;
    setTimeout(() => { pressingSubmit = false; }, 800);
  });

  // Validate a field when the visitor leaves it; once flagged, re-check as they type. An empty
  // field they only passed through isn't flagged on blur; "required" waits for the submit.
  form.addEventListener("focusout", async (event) => {
    const name = event.target.name;
    if (!name || !config.targets[name] || pressingSubmit) return;
    // Leaving one checkbox for the next one in the same group isn't leaving the group.
    if (event.relatedTarget?.name === name) return;
    const value = readValues(form)[name];
    const empty = Array.isArray(value) ? !value.length : !String(value ?? "").trim();
    if (empty && !flagged.has(name)) return;
    const fields = await loadSchema().catch(() => null);
    if (!fields || pressingSubmit) return;
    const field = fields.find((f) => targetOf(f) === name);
    if (field) showError(form, name, messageFor(field, readValues(form)[name]), flagged);
  });
  const recheck = async (event) => {
    const name = event.target.name;
    if (!flagged.has(name)) return;
    const fields = await loadSchema().catch(() => null);
    const field = fields?.find((f) => targetOf(f) === name);
    if (field) showError(form, name, messageFor(field, readValues(form)[name]), flagged);
  };
  form.addEventListener("input", recheck);
  form.addEventListener("change", recheck);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setFormError(form, "");
    setBusy(button, true, buttonText);
    try {
      const fields = await loadSchema();
      const values = readValues(form);

      // Client-side checks first, from the schema.
      let first = null;
      for (const field of fields) {
        const name = targetOf(field);
        const message = messageFor(field, values[name]);
        showError(form, name, message, flagged);
        if (message && !first) first = name;
      }
      if (first) {
        focusControl(form, first);
        return;
      }

      // PHONE goes out as E.164 (the server's format), whatever the visitor typed.
      const phoneField = fields.find((f) => validationOf(f).format === "PHONE");
      if (phoneField && values[targetOf(phoneField)]) {
        values[targetOf(phoneField)] = toE164(values[targetOf(phoneField)]);
      }

      await createSubmission(config.formId, toSubmissionValues(fields, values));
      showThanks(form, values, fields);
    } catch (err) {
      const fields = await loadSchema().catch(() => []);
      const mapped = mapServerErrors(err, fields);
      const names = Object.keys(mapped);
      if (names.length) {
        for (const name of names) showError(form, name, mapped[name], flagged);
        focusControl(form, names[0]);
      } else {
        console.error("Quote form:", err);
        setFormError(form, "Your request didn’t go through. Please check your connection and try again.");
      }
    } finally {
      setBusy(button, false, buttonText);
    }
  });
}

/** The form's values keyed by target: a string per field, an array for a checkbox group. */
function readValues(form) {
  const data = new FormData(form);
  const values = {};
  for (const el of form.elements) {
    if (!el.name || el.name in values) continue;
    values[el.name] = el.type === "checkbox" ? data.getAll(el.name) : String(data.get(el.name) ?? "");
  }
  return values;
}

/** US numbers typed any common way → +1XXXXXXXXXX. Anything else is left for the check to judge. */
function toE164(value) {
  const v = normalizePhone(value);
  const digits = v.replace(/\D/g, "");
  if (v.startsWith("+")) return "+" + digits;
  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  return v;
}

/** One field's visitor-facing message, or "" when it passes. Every rule comes from the schema. */
function messageFor(field, value) {
  const label = labelOf(field).replace(/\s*\(optional\)\s*$/i, "");
  const rules = validationOf(field);
  if (isMulti(field)) {
    const picked = Array.isArray(value) ? value.filter(Boolean) : [];
    return isRequired(field) && !picked.length ? `Choose at least one option for ${lower(label)}.` : "";
  }
  const v = String(value ?? "").trim();
  if (isRequired(field) && !v) return `Please enter ${article(label)}.`;
  if (!v) return "";
  if (rules.format === "EMAIL" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "Please enter a valid email address, like name@business.com.";
  if (rules.format === "PHONE" && !/^\+[1-9]\d{6,14}$/.test(toE164(v))) return "Please enter a 10-digit phone number, like 916-555-0123.";
  if (rules.pattern && !new RegExp(rules.pattern).test(v)) return /zip/i.test(label) ? "Please enter a 5-digit ZIP code." : `Please check ${lower(label)}.`;
  if (rules.minLength && v.length < rules.minLength) return /zip/i.test(label) ? "Please enter a 5-digit ZIP code." : `${label} must be at least ${rules.minLength} characters.`;
  if (rules.maxLength && v.length > rules.maxLength) return `${label} must be ${rules.maxLength} characters or fewer.`;
  return "";
}

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const article = (label) => (/^your\b/i.test(label) ? lower(label) : "your " + lower(label));

/** The server's per-field violations, keyed by control name (the field's target). */
function mapServerErrors(err, fields) {
  const byTarget = new Map(fields.map((f) => [targetOf(f), f]));
  const errors = {};
  for (const violation of submissionViolations(err)) {
    const name = violation.errorPath.split("/")[0];
    const field = byTarget.get(name);
    if (!field) continue;
    console.debug("wix-forms: server violation", violation.errorPath, violation.errorType, violation.errorMessage);
    const label = labelOf(field).replace(/\s*\(optional\)\s*$/i, "");
    errors[name] =
      violation.errorType === "REQUIRED_VALUE_ERROR" ? `Please enter ${article(label)}.` :
      violation.errorType === "FORMAT_ERROR" && validationOf(field).format === "EMAIL" ? "Please enter a valid email address, like name@business.com." :
      violation.errorType === "FORMAT_ERROR" && validationOf(field).format === "PHONE" ? "Please enter a 10-digit phone number, like 916-555-0123." :
      `Please check ${lower(label)}.`;
  }
  return errors;
}

/** Fill (or clear) one control's error node and keep aria-invalid in step with it. */
function showError(form, name, message, flagged) {
  const node = form.querySelector(`#err-${CSS.escape(name)}`);
  if (node) node.textContent = message;
  const control = form.elements.namedItem(name);
  const target = control instanceof RadioNodeList ? control[0]?.closest("fieldset") : control;
  if (target) {
    if (message) target.setAttribute("aria-invalid", "true");
    else target.removeAttribute("aria-invalid");
  }
  if (message) flagged.add(name);
  else flagged.delete(name);
}

function setFormError(form, message) {
  const node = form.querySelector("#err-form");
  if (node) node.textContent = message;
}

function setBusy(button, busy, text) {
  if (!button) return;
  button.disabled = busy;
  if (busy) button.setAttribute("aria-busy", "true");
  else button.removeAttribute("aria-busy");
  button.textContent = busy ? "Sending…" : text;
}

/** Move focus to a control by name; a checkbox group focuses its first box. */
function focusControl(form, name) {
  const control = form.elements.namedItem(name);
  const node = control instanceof RadioNodeList ? control[0] : control;
  node?.focus?.();
}

/** Swap the form for a thank-you that says what happens next, and announce it. */
function showThanks(form, values, fields) {
  const nameField = fields.find((f) => f.identifier === "CONTACTS_FIRST_NAME");
  const emailField = fields.find((f) => validationOf(f).format === "EMAIL");
  const firstName = String(values[targetOf(nameField)] ?? "").trim().split(/\s+/)[0];
  const email = String(values[targetOf(emailField)] ?? "").trim();

  const panel = document.createElement("div");
  panel.className = "quote-thanks";
  panel.setAttribute("role", "status");
  const heading = document.createElement("h3");
  heading.tabIndex = -1;
  heading.textContent = firstName ? `Thank you, ${firstName}. Your request is in.` : "Thank you. Your request is in.";
  const body = document.createElement("p");
  body.textContent = email
    ? `Your quote and suggested mail routes will arrive at ${email} within one business day.`
    : "Your quote and suggested mail routes will arrive in your inbox within one business day.";
  panel.append(heading, body);

  form.hidden = true;
  form.after(panel);
  heading.focus({ preventScroll: true });
  panel.scrollIntoView({ behavior: "smooth", block: "center" });
}
