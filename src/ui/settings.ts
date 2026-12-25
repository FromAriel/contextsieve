import { button, el } from "./dom";
import {
  hostedKeyPrefix,
  modelDownload,
  modelName,
  readHostedKey,
} from "./shop";

/**
 * How questions are read. The hosted key lives only in this closure: it is never
 * stored, logged, placed in a URL or handed to anything but runTurn.
 */
export function createSettings(onChange: (message: string) => void) {
  let hostedKey = "";
  let localOnly = false;
  let busy = false;

  const current = el("span", { class: "cs-reader-name" });
  const notice = el("p", { class: "cs-notice" });
  const problem = el("p", { class: "cs-field-error", id: "cs-key-error" });
  const input = el("input", {
    id: "otari-key",
    type: "password",
    autocomplete: "off",
    spellcheck: "false",
    "data-agent-check": "key",
    "aria-describedby": "cs-key-error cs-key-help",
  });
  const save = el(
    "button",
    { type: "submit", class: "cs-button", "data-agent-check": "key-save" },
    "Use Otari",
  );
  const useLocal = button("Stop using Otari", () => {
    choose("");
    syncControls();
    onChange("Questions are read in this browser again. Key cleared.");
  });
  const doubleCheck = el("input", {
    id: "double-check",
    type: "checkbox",
    "aria-describedby": "cs-check-help",
  });
  doubleCheck.addEventListener("change", () => {
    describe();
    onChange(
      doubleCheck.checked
        ? `${modelName} will double-check each reading.`
        : `${modelName} is off.`,
    );
  });
  const checkOption = el(
    "div",
    { class: "cs-check" },
    doubleCheck,
    el(
      "label",
      { for: "double-check" },
      `Double-check each reading with ${modelName}`,
    ),
    el(
      "p",
      { id: "cs-check-help" },
      `A small AI model that runs in this browser. It downloads once, about ${modelDownload}, and adds a few seconds to each question. If it reads a question differently, you are asked to confirm.`,
    ),
  );
  const form = el(
    "form",
    { class: "cs-key-form", autocomplete: "off" },
    el(
      "p",
      { id: "cs-key-help" },
      `To have a hosted AI model read questions instead, paste an Otari key. Your question and the released result then go to Otari. The key is kept in memory only, and is gone when you switch back or reload.`,
    ),
    el("label", { for: "otari-key" }, "Otari API key (optional)"),
    el("div", { class: "cs-field" }, input, save),
    problem,
  );
  const details = el(
    "details",
    { class: "cs-reader" },
    el(
      "summary",
      {},
      "Questions are read by ",
      current,
      el("span", { class: "cs-change" }, "Model settings"),
    ),
    checkOption,
    form,
  );
  const element = el(
    "div",
    { class: "cs-settings" },
    details,
    notice,
    useLocal,
  );

  function showProblem(message: string) {
    problem.textContent = message;
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }

  function describe() {
    if (hostedKey) current.textContent = "a hosted model at Otari";
    else
      current.textContent = doubleCheck.checked
        ? `plain code and ${modelName}, in this browser`
        : "plain code, in this browser";
  }

  function choose(key: string) {
    hostedKey = key;
    input.value = "";
    showProblem("");
    details.open = false;
    describe();
    if (key)
      notice.textContent =
        "Hosted mode is on. Your question and the released result go to Otari.";
    else if (localOnly)
      notice.textContent =
        "Hosted models are off while your own file is open, so no question or result is sent to one.";
    notice.hidden = !key && !localOnly;
    useLocal.hidden = !key;
  }

  function syncControls() {
    for (const control of [input, save]) control.disabled = busy || localOnly;
    useLocal.disabled = busy;
    doubleCheck.disabled = busy || Boolean(hostedKey);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || localOnly) return;
    const key = readHostedKey(input.value);
    if (!key) {
      showProblem(`Paste a whole Otari key. It begins with ${hostedKeyPrefix}`);
      input.focus();
      return;
    }
    choose(key);
    syncControls();
    onChange("Hosted mode is on. Questions and released results go to Otari.");
  });
  choose("");

  return {
    element,
    key: () => hostedKey,
    doubleCheck: () => doubleCheck.checked && !hostedKey,
    setBusy(value: boolean) {
      busy = value;
      syncControls();
    },
    /** Clears any key. While it is on, no hosted model can be used. */
    setLocalOnly(value: boolean) {
      localOnly = value;
      choose("");
      syncControls();
    },
  };
}
