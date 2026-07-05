import React, { createContext, useContext, useCallback, useRef, useEffect, type ReactNode } from 'react';
import { playHover, playUnhover, playSelect, playClose, warmUpAudio } from './sounds';

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */
type SfxName = 'hover' | 'unhover' | 'select' | 'close';

interface SfxContextValue {
  /** Manually trigger any sound */
  play: (name: SfxName) => void;
  /** Enable / disable all sounds (default: true) */
  setEnabled: (v: boolean) => void;
}

const SfxContext = createContext<SfxContextValue | null>(null);

/* ------------------------------------------------------------------ */
/*  Tuning constants                                                  */
/* ------------------------------------------------------------------ */
const INTERACTIVE_SELECTOR =
  'a,button,[role="button"],[tabindex]:not([tabindex="-1"]),input,select,textarea';

// Minimum spacing between consecutive hover sounds (ms).
const HOVER_MIN_INTERVAL = 35;

// When the cursor leaves an interactive element, defer the unhover sound
// by this window so a quick re-enter (or move to the next interactive
// element) can cancel it, avoiding the hover/unhover "static cut".
const UNHOVER_DEFER_WINDOW = 90;

/* ------------------------------------------------------------------ */
/*  Provider — wraps app, adds global document-level listeners         */
/* ------------------------------------------------------------------ */
export const SfxProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const enabledRef = useRef(true);

  // Timestamp of the last hover sound played (for throttling).
  const lastHoverAt = useRef(0);
  // The interactive element the cursor is currently "inside".
  const currentElRef = useRef<Element | null>(null);
  // Pending leave timer handle.
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const play = useCallback((name: SfxName) => {
    if (!enabledRef.current) return;
    switch (name) {
      case 'hover':   playHover();   break;
      case 'unhover': playUnhover(); break;
      case 'select':  playSelect();  break;
      case 'close':   playClose();   break;
    }
  }, []);

  const setEnabled = useCallback((v: boolean) => {
    enabledRef.current = v;
  }, []);

  /* Global event delegation — single listener per event type */
  useEffect(() => {
    const matchesInteractive = (el: Element | null): boolean => {
      if (!el) return false;
      return el.matches?.(INTERACTIVE_SELECTOR) ?? false;
    };

    // Resolve the interactive ancestor of any element (handles nested children).
    const resolveInteractive = (el: Element | null): Element | null => {
      let cur: Element | null = el;
      while (cur && cur !== document.body) {
        if (matchesInteractive(cur)) return cur;
        cur = cur.parentElement;
      }
      return null;
    };

    /* ── Enter (mouseover) ── */
    const onEnter = (e: MouseEvent): void => {
      if (!enabledRef.current) return;
      const target = resolveInteractive(e.target as Element | null);
      if (!target) return;

      // ★ Always cancel a pending leave first — the mouse may be moving between
      //    children of the same interactive element (e.g. <button><span>…</span></button>).
      //    Previously the timer was only cancelled when target !== currentElRef, which let
      //    intra-element child traversal (mouseout → timer start → mouseover → early return
      //    without cancellation) fire the timer → unhover → next mouseover re-triggers hover → loop.
      if (leaveTimer.current) {
        clearTimeout(leaveTimer.current);
        leaveTimer.current = null;
      }

      // Same interactive element — nothing more to do once the timer is cleared.
      if (currentElRef.current === target) return;

      // Throttle: prevent machine-gun hover sounds on rapid sweeps.
      const now = performance.now();
      if (now - lastHoverAt.current < HOVER_MIN_INTERVAL) {
        // Still update the current element so leave logic stays correct.
        currentElRef.current = target;
        return;
      }
      lastHoverAt.current = now;

      currentElRef.current = target;
      playHover();
    };

    /* ── Leave (mouseout) ── */
    const onLeave = (e: MouseEvent): void => {
      if (!enabledRef.current) return;
      const target = resolveInteractive(e.target as Element | null);
      if (!target) return;

      // ★ If the relatedTarget is also inside the same interactive element, the
      //    mouse is just moving between children — no actual leave happened, so
      //    don't start the leave timer at all.
      const related = resolveInteractive(e.relatedTarget as Element | null);
      if (related === target) return;

      // Clear any previous leave timer (safety).
      if (leaveTimer.current) {
        clearTimeout(leaveTimer.current);
        leaveTimer.current = null;
      }

      // Defer the unhover so onEnter can cancel it if the user is moving
      // directly to another interactive element.
      leaveTimer.current = setTimeout(() => {
        leaveTimer.current = null;
        // Only fire if we actually left an interactive element to non-interactive space.
        if (currentElRef.current === target) {
          currentElRef.current = null;
        }
        playUnhover();
      }, UNHOVER_DEFER_WINDOW);
    };

    /* ── Click (select) ── */
    const onClick = (e: MouseEvent): void => {
      if (!enabledRef.current) return;
      const target = resolveInteractive(e.target as Element | null);
      if (!target) return;
      playSelect();
    };

    /* ── Warm up audio on the very first user gesture ── */
    const onFirstGesture = (): void => {
      warmUpAudio();
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      window.removeEventListener('pointermove', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('pointermove', onFirstGesture, { once: true, passive: true });

    document.addEventListener('mouseover', onEnter, { passive: true });
    document.addEventListener('mouseout', onLeave, { passive: true });
    document.addEventListener('click', onClick, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      window.removeEventListener('pointermove', onFirstGesture);
      document.removeEventListener('mouseover', onEnter);
      document.removeEventListener('mouseout', onLeave);
      document.removeEventListener('click', onClick);
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    };
  }, []);

  return (
    <SfxContext.Provider value={{ play, setEnabled }}>
      {children}
    </SfxContext.Provider>
  );
};

/* ------------------------------------------------------------------ */
/*  Hook                                                              */
/* ------------------------------------------------------------------ */
export const useSfx = (): SfxContextValue => {
  const ctx = useContext(SfxContext);
  if (!ctx) throw new Error('useSfx must be used within <SfxProvider>');
  return ctx;
};
