import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * Keyboard controls as keycaps, the way most driving games show them: grouped by
 * action with a one-word label, keys light up while held, and the full strip
 * steps aside once you've used each one (just Tab and R stay, faded).
 * Touch devices have on-screen controls instead; this is hidden there by CSS.
 */
type Group = 'go' | 'brake' | 'steer' | 'next' | 'reset';

const GROUP_OF: Record<string, Group> = {
  ArrowUp: 'go', KeyW: 'go',
  ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
  ArrowLeft: 'steer', ArrowRight: 'steer', KeyA: 'steer', KeyD: 'steer',
  Tab: 'next', KeyE: 'next',
  KeyR: 'reset',
};

const LEARNED = 'tlp.controlsLearned';
const readLearned = () => {
  try {
    return localStorage.getItem(LEARNED) === '1';
  } catch {
    return false;
  }
};

function Key({ k, down, wide }: { k: string; down: boolean; wide?: boolean }) {
  return <kbd class={`kc${down ? ' on' : ''}${wide ? ' wide' : ''}`}>{k}</kbd>;
}

export function ControlsHint() {
  const [held, setHeld] = useState<Set<string>>(new Set());
  const used = useRef(new Set<Group>());
  const [learned, setLearned] = useState(readLearned());

  useEffect(() => {
    const onKey = (e: KeyboardEvent, isDown: boolean) => {
      if (!(e.code in GROUP_OF)) return;
      setHeld((h) => {
        const n = new Set(h);
        if (isDown) n.add(e.code);
        else n.delete(e.code);
        return n;
      });
      if (!isDown) return;
      used.current.add(GROUP_OF[e.code]!);
      if (!learned && (['go', 'brake', 'steer'] as const).every((g) => used.current.has(g))) {
        // Leave it up a moment so the player sees all three lit.
        setTimeout(() => {
          setLearned(true);
          try {
            localStorage.setItem(LEARNED, '1');
          } catch {
            /* private mode */
          }
        }, 2500);
      }
    };
    const dn = (e: KeyboardEvent) => onKey(e, true);
    const up = (e: KeyboardEvent) => onKey(e, false);
    const blur = () => setHeld(new Set());
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', dn);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [learned]);

  const on = (...codes: string[]) => codes.some((c) => held.has(c));

  return (
    <div class={`controls-hint${learned ? ' compact' : ''}`} data-testid="controls-hint" aria-label="Keyboard controls">
      {!learned && (
        <>
          <div class="ch-group">
            <div class="arrows">
              <span />
              <Key k="↑" down={on('ArrowUp', 'KeyW')} />
              <span />
              <Key k="←" down={on('ArrowLeft', 'KeyA')} />
              <Key k="↓" down={on('ArrowDown', 'KeyS', 'Space')} />
              <Key k="→" down={on('ArrowRight', 'KeyD')} />
            </div>
            <div class="ch-label">
              <b>Drive</b>
              <small>↓ brakes, then reverses · or WASD</small>
            </div>
          </div>
          <i class="ch-sep" />
        </>
      )}
      <div class="ch-group">
        <Key k="Tab" down={on('Tab', 'KeyE')} wide />
        <div class="ch-label"><b>Next stop</b></div>
      </div>
      <div class="ch-group">
        <Key k="R" down={on('KeyR')} />
        <div class="ch-label"><b>Unstuck</b></div>
      </div>
    </div>
  );
}
