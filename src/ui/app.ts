import type { RunTurn, TurnOutcome } from "../contract";
import "./app.css";
import { acceptDrops, createDataPanel } from "./data-panel";
import {
  exampleQuestions,
  type DatasetOptions,
  type DatasetSummary,
} from "./dataset";
import { el } from "./dom";
import { createHistory } from "./history";
import {
  exampleList,
  firstVisit,
  introduction,
  orderBook,
  pageFooter,
  pageHeader,
  questionForm,
} from "./page";
import { createSettings } from "./settings";
import { renderSlip, type Progress } from "./slip";
import { describeTurn, type Turn } from "./turns";

export type { DatasetOptions, DatasetSummary } from "./dataset";

export interface AppOptions {
  runTurn: RunTurn;
  /**
   * Complete questions for the sample shop. Include an answer, a clarification
   * and a refusal. An owner's file gets examples made from its own names.
   */
  examples: string[];
  dataset: DatasetOptions;
}

const millisecondsPerSecond = 1000;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function mountApp(
  root: HTMLElement,
  { runTurn, examples, dataset }: AppOptions,
) {
  const turns = new Map<number, Turn>();
  const slips = new Map<number, ReturnType<typeof renderSlip>>();
  let nextId = 0;
  let selected: Turn | undefined;
  let controller: AbortController | undefined;
  let switching = false;
  let modelReady = false;
  let data = dataset.sample;
  /** Example questions that have not been asked yet. */
  let offered: string[] = [];
  // The runner shares one engine and one order book, so a cancelled call has to
  // settle before another question starts or the order book changes.
  let previousCall: Promise<unknown> = Promise.resolve();

  const announcer = el("p", { class: "cs-hidden", role: "status" });
  const announce = (message: string) => {
    announcer.textContent = message;
  };

  const { form, input, send } = questionForm();
  const settings = createSettings((message) => {
    announce(message);
    input.focus();
  });
  const history = createHistory((id) => {
    const turn = turns.get(id);
    if (turn) show(turn);
  });
  const openFile = (file: File) =>
    void switchData(() => dataset.open(file), file.name);
  const dataPanel = createDataPanel(dataset.template, {
    onFile: openFile,
    onSample: () => void switchData(() => dataset.useSample(), ""),
  });
  const stage = el("div", { class: "cs-stage" });
  const moreExamples = el("section");
  const book = el("div");
  const app = el(
    "div",
    { class: "cs-app" },
    pageHeader(),
    dataPanel.element,
    el(
      "main",
      {},
      introduction(),
      el("div", { class: "cs-ask" }, form, settings.element),
      el(
        "div",
        { class: "cs-columns" },
        stage,
        el(
          "aside",
          { "aria-label": "Earlier questions and order book" },
          history.element,
          moreExamples,
          book,
        ),
      ),
    ),
    pageFooter(),
    announcer,
  );

  /** Starts afresh with an order book. Nothing from the last one is kept. */
  function useData(next: DatasetSummary, fileName: string) {
    data = next;
    turns.clear();
    slips.clear();
    history.clear();
    selected = undefined;
    input.value = "";
    delete app.dataset.started;
    settings.setLocalOnly(next.source === "file");
    dataPanel.show(next, fileName);
    const questions =
      next.source === "file" ? exampleQuestions(next) : examples;
    stage.replaceChildren(firstVisit(exampleList(questions, ask)));
    moreExamples.hidden = true;
    offered = questions;
    book.replaceChildren(orderBook(next));
  }

  async function switchData(
    load: () => Promise<DatasetSummary>,
    fileName: string,
  ) {
    if (switching) return;
    switching = true;
    cancel();
    dataPanel.setLoading(true);
    syncBusy();
    announce(fileName ? `Reading ${fileName}…` : "Opening the sample shop…");
    let problem = "";
    try {
      await previousCall;
      useData(await load(), fileName);
    } catch (error) {
      problem = messageOf(error);
    }
    switching = false;
    dataPanel.setLoading(false);
    syncBusy();
    if (problem) {
      dataPanel.showProblem(problem);
      announce(`The order book was not changed. ${problem}`);
      return;
    }
    dataPanel.current.focus();
    announce(fileName ? `${fileName} is open.` : "The sample shop is open.");
  }

  /** Puts a turn on the stage. Focus moves to it unless told otherwise. */
  function show(turn: Turn, moveFocus = true) {
    selected = turn;
    history.select(turn.id);
    let view = slips.get(turn.id);
    if (!view) {
      const downloads = settings.doubleCheck() && !modelReady;
      const confirm = (question: string) => ask(question, true);
      view = renderSlip(turn, { ask, confirm, edit, cancel }, downloads);
      slips.set(turn.id, view);
    }
    stage.replaceChildren(view.slip);
    if (moveFocus) view.heading.focus({ preventScroll: true });
    syncBusy();
    if (!moveFocus) return;
    view.slip.scrollIntoView({ block: "nearest" });
    if (view.slip.getBoundingClientRect().top < 0)
      view.slip.scrollIntoView({ block: "start" });
  }

  function edit(question: string) {
    input.value = question;
    input.focus();
    input.select();
  }

  function cancel() {
    controller?.abort(new DOMException("Cancelled by visitor", "AbortError"));
  }

  /** Turns off everything that would start a second question. */
  function syncBusy() {
    const busy = switching || Boolean(controller);
    send.disabled = busy;
    settings.setBusy(busy);
    for (const control of app.querySelectorAll<HTMLButtonElement>(
      ".cs-examples button, .cs-option, .cs-slip-footer .cs-primary",
    ))
      control.disabled = busy;
  }

  function finish(turn: Turn, state: Turn["state"]) {
    controller = undefined;
    // The order book changed while this question was stopping.
    if (!turns.has(turn.id)) return syncBusy();
    const focused = document.activeElement;
    const followFocus =
      !focused || focused === document.body || stage.contains(focused);
    turn.state = state;
    slips.delete(turn.id);
    history.update(turn);
    // A visitor reading an earlier answer is left where they are.
    if (selected === turn) show(turn, followFocus);
    syncBusy();
    const { label, summary } = describeTurn(turn);
    announce(label === summary ? `${label}.` : `${label}. ${summary}.`);
  }

  /** A confirmed question is not checked again, so it cannot be sent back twice. */
  function ask(question: string, confirmed = false) {
    if (controller || switching) return;
    const current = new AbortController();
    controller = current;
    // An owner's file is never paired with a hosted model.
    const hostedKey = data.source === "file" ? "" : settings.key();
    const turn: Turn = {
      id: nextId,
      question,
      mode: hostedKey ? "hosted" : "local",
      data,
      state: { kind: "running" },
    };
    nextId += 1;
    turns.set(turn.id, turn);
    app.dataset.started = "";
    offered = offered.filter((example) => example !== question);
    moreExamples.hidden = !offered.length;
    moreExamples.replaceChildren(
      el("h2", {}, "More to try"),
      exampleList(offered, ask),
    );
    input.value = "";
    history.update(turn);
    show(turn);
    void run(
      turn,
      current.signal,
      { hostedKey, doubleCheck: settings.doubleCheck() && !confirmed },
      slips.get(turn.id)?.progress,
    );
  }

  async function run(
    turn: Turn,
    signal: AbortSignal,
    { hostedKey, doubleCheck }: { hostedKey: string; doubleCheck: boolean },
    progress: Progress | undefined,
  ) {
    const started = performance.now();
    const clock = setInterval(() => {
      const seconds = (performance.now() - started) / millisecondsPerSecond;
      if (progress) progress.elapsed.textContent = `${Math.floor(seconds)} s`;
    }, millisecondsPerSecond);
    const onStatus = (message: string) => {
      if (signal.aborted || turn.state.kind !== "running") return;
      if (progress) progress.status.textContent = message;
      announce(message);
    };
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });

    try {
      await Promise.race([previousCall, aborted]);
      signal.throwIfAborted();
      const call = (async (): Promise<TurnOutcome> =>
        runTurn(turn.question, {
          hostedKey: hostedKey || undefined,
          doubleCheck,
          onStatus,
          signal,
        }))();
      previousCall = call.catch(() => undefined);
      const outcome = await Promise.race([call, aborted]);
      if (outcome.mode === "local" && outcome.timings?.inferenceMs)
        modelReady = true;
      finish(turn, { kind: "done", outcome });
    } catch (error) {
      if (signal.aborted) {
        finish(turn, { kind: "stopped" });
        return;
      }
      const message = messageOf(error);
      finish(turn, {
        kind: "failed",
        // A provider could echo the key back in an error.
        message: hostedKey ? message.replaceAll(hostedKey, "[key]") : message,
      });
    } finally {
      clearInterval(clock);
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (question) ask(question);
    else input.focus();
  });
  acceptDrops(app, openFile, dataPanel.showDropTarget);

  useData(dataset.sample, "");
  root.replaceChildren(app);
}
