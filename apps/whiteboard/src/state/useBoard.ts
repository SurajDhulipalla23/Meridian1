/**
 * Owns everything about one open board: loading it, the local canvas draft and
 * its autosave, AI review, comment actions and submitting.
 *
 * The canvas draft (name, description, cards, connections) is owned by the
 * browser: after the first load, server responses never overwrite it, so a
 * response arriving mid-edit cannot clobber what the user is typing. Everything
 * else (comments, submitted versions, submit blockers) is owned by the server
 * and replaced wholesale from each response.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Comment, FrozenSpec } from "@meridian/spec";
import { ApiError, api, type BoardView, type OwnerCommentEvent, type ReviewSummary, type SpecSummary } from "../api/client";
import type { Draft, DraftEdit } from "./boardEdits";

const AUTOSAVE_DELAY_MS = 700;

export type SaveStatus = "saved" | "unsaved" | "saving" | "error" | "conflict";

export interface ReviewState {
  comments: Comment[];
  specs: SpecSummary[];
  submitBlockers: string[];
  changedSinceLastSpec: boolean;
  reviewRound: number;
}

export interface Notice {
  tone: "info" | "error";
  text: string;
}

const toDraft = ({ board }: BoardView): Draft => ({
  name: board.name,
  description: board.description,
  cards: board.cards,
  connections: board.connections,
});

const toReviewState = (view: BoardView): ReviewState => ({
  comments: view.comments,
  specs: view.specs,
  submitBlockers: view.submitBlockers,
  changedSinceLastSpec: view.changedSinceLastSpec,
  reviewRound: view.board.reviewRound,
});

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function describeReview({ raised, resolved, reopened }: ReviewSummary): string {
  const parts = [
    raised > 0 && plural(raised, "new question", "new questions"),
    resolved > 0 && `${resolved} resolved`,
    reopened > 0 && plural(reopened, "needs more detail", "need more detail"),
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? `Review finished: ${parts.join(", ")}.` : "Review finished: no new questions.";
}

export function useBoard(boardId: string) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewState, setReviewState] = useState<ReviewState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const [isReviewing, setIsReviewing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Save bookkeeping lives in refs: it must be readable synchronously from
  // timers and in-flight requests without waiting for a render.
  const draftRef = useRef<Draft | null>(null);
  const revisionRef = useRef(0);
  const hasUnsavedEdits = useRef(false);
  const saveLoop = useRef<Promise<boolean> | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const reviewInFlight = useRef(false);

  const adopt = useCallback((view: BoardView) => {
    revisionRef.current = view.board.revision;
    setReviewState(toReviewState(view));
  }, []);

  const load = useCallback(async () => {
    try {
      const view = await api.getBoard(boardId);
      draftRef.current = toDraft(view);
      hasUnsavedEdits.current = false;
      setDraft(draftRef.current);
      adopt(view);
      setSaveStatus("saved");
      setLoadError(null);
    } catch (error) {
      setLoadError(messageOf(error));
    }
  }, [boardId, adopt]);

  /** PUT the latest draft, repeating while edits keep arriving. Resolves false if a save failed. */
  const runSaveLoop = useCallback(async (): Promise<boolean> => {
    while (hasUnsavedEdits.current && draftRef.current) {
      hasUnsavedEdits.current = false;
      setSaveStatus("saving");
      try {
        adopt(await api.saveCanvas(boardId, { ...draftRef.current, baseRevision: revisionRef.current }));
      } catch (error) {
        hasUnsavedEdits.current = true;
        setSaveStatus(error instanceof ApiError && error.status === 409 ? "conflict" : "error");
        return false;
      }
    }
    setSaveStatus("saved");
    return true;
  }, [boardId, adopt]);

  /** Save now (joining a save already in progress). Resolves true once the server has the latest draft. */
  const saveNow = useCallback((): Promise<boolean> => {
    window.clearTimeout(saveTimer.current);
    saveLoop.current ??= runSaveLoop().finally(() => {
      saveLoop.current = null;
    });
    return saveLoop.current;
  }, [runSaveLoop]);

  const scheduleSave = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    // A review writes the board back when it finishes, so saving while one is
    // running would be silently undone. Edits wait and are saved right after.
    if (reviewInFlight.current) return;
    saveTimer.current = window.setTimeout(() => void saveNow(), AUTOSAVE_DELAY_MS);
  }, [saveNow]);

  const edit = useCallback(
    (change: DraftEdit) => {
      const current = draftRef.current;
      if (!current) return;
      const next = change(current);
      if (next === current) return;
      draftRef.current = next;
      hasUnsavedEdits.current = true;
      setDraft(next);
      setSaveStatus((status) => (status === "conflict" ? status : "unsaved"));
      scheduleSave();
    },
    [scheduleSave],
  );

  const review = useCallback(async () => {
    if (reviewInFlight.current) return;
    if (!(await saveNow())) {
      setNotice({ tone: "error", text: "Your latest changes couldn't be saved, so the review didn't start." });
      return;
    }
    reviewInFlight.current = true;
    setIsReviewing(true);
    try {
      const result = await api.review(boardId);
      adopt(result);
      setNotice({ tone: "info", text: describeReview(result.reviewSummary) });
    } catch (error) {
      setNotice({ tone: "error", text: `The review didn't finish. ${messageOf(error)}` });
    } finally {
      reviewInFlight.current = false;
      setIsReviewing(false);
      if (hasUnsavedEdits.current) void saveNow();
    }
  }, [boardId, adopt, saveNow]);

  const sendCommentEvent = useCallback(
    async (commentId: string, event: OwnerCommentEvent): Promise<boolean> => {
      try {
        const view = await api.commentEvent(boardId, commentId, event);
        // A canvas save may have landed in between; only the server-owned part is taken.
        setReviewState(toReviewState(view));
        return true;
      } catch (error) {
        setNotice({ tone: "error", text: messageOf(error) });
        return false;
      }
    },
    [boardId],
  );

  /** Freeze the saved canvas into a new version. Resolves with the spec, or null if it could not be submitted. */
  const submit = useCallback(async (): Promise<FrozenSpec | null> => {
    setIsSubmitting(true);
    try {
      if (!(await saveNow())) {
        setNotice({ tone: "error", text: "Your latest changes couldn't be saved, so nothing was submitted." });
        return null;
      }
      const spec = await api.submit(boardId);
      setReviewState(toReviewState(await api.getBoard(boardId)));
      return spec;
    } catch (error) {
      if (error instanceof ApiError && error.blockers.length > 0) {
        const { blockers } = error;
        setReviewState((state) => state && { ...state, submitBlockers: blockers });
      }
      setNotice({ tone: "error", text: messageOf(error) });
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }, [boardId, saveNow]);

  const dismissNotice = useCallback(() => setNotice(null), []);

  useEffect(() => {
    void load();
    return () => {
      // Leaving the board: don't wait for the debounce.
      window.clearTimeout(saveTimer.current);
      if (hasUnsavedEdits.current && !reviewInFlight.current) void saveNow();
    };
  }, [load, saveNow]);

  return {
    draft,
    reviewState,
    loadError,
    saveStatus,
    isReviewing,
    isSubmitting,
    notice,
    edit,
    /** Retry after a failed save. */
    saveNow,
    /** Discard local edits and take the server's copy (used after a save conflict). */
    reload: load,
    review,
    sendCommentEvent,
    submit,
    dismissNotice,
  };
}
