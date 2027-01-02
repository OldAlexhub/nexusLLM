import { useState, useLayoutEffect } from "react";
import { TurnHistory, type Report, type Reading } from "./velocity";

function ms(value?: number) {
  return value === undefined ? "Unavailable" : Math.round(value) + " ms";
}

function change(current: number, previous: number) {
  const diff = Math.round(current) - Math.round(previous);
  return (
    ms(previous) +
    " → " +
    ms(current) +
    " (" +
    (diff > 0 ? "+" : "") +
    diff +
    " ms)"
  );
}

export function useVelocity(configuration: string) {
  const [history] = useState(() => new TurnHistory());
  const [timing, setTiming] = useState(false);
  const [compare, setCompare] = useState(false);
  const [report, show] = useState<Report>();

  function reset() {
    history.reset();
    show(undefined);
  }

  useLayoutEffect(() => {
    show(undefined);
    return () => history.reset();
  }, [configuration, history]);

  return {
    reset,
    begin(eligible: boolean) {
      if (!eligible) {
        reset();
        return;
      }
      show(undefined);
      return history.begin(timing, compare);
    },
    discard(turn: Reading) {
      history.discard(turn);
    },
    finish(turn: Reading) {
      const next = history.finish(turn, compare);
      if (next) show(next);
    },
    controls: (
      <fieldset className="velocity-controls">
        <legend>Velocity · this workspace view only</legend>
        <label>
          <input
            type="checkbox"
            checked={timing}
            onChange={(e) => {
              reset();
              setTiming(e.target.checked);
            }}
          />{" "}
          Show reply timings
        </label>
        <label>
          <input
            type="checkbox"
            checked={compare}
            onChange={(e) => {
              reset();
              setCompare(e.target.checked);
            }}
          />{" "}
          Compare consecutive replies
        </label>
        <p>
          Applies to the next general chat request. Changing either switch
          clears the readings.
        </p>
        {compare && (
          <details>
            <summary>What can change a timing?</summary>
            <p>
              Prompt length, machine load and warm resources can all affect
              results. In one offline ATLAS trial a fixed 32-token public header
              cost 145.449 s to build and 1.334 ms to restore. First content on
              a second question took 113.212 s with restoration versus 274.696 s
              fresh. Worker warmth and order differed. Studio never reuses a
              prefix through these controls.
            </p>
          </details>
        )}
      </fieldset>
    ),
    panel: report && (
      <details className="nexus-fold nexus-activity">
        <summary>
          Velocity ·{" "}
          {timing
            ? "First answer text " + ms(report.current.first)
            : "Reply comparison"}
        </summary>
        {timing && (
          <>
            <div>Browser total · {ms(report.current.total)}</div>
            <div>
              Server first activity (TTFT, includes reasoning) ·{" "}
              {ms(report.current.activity)}
            </div>
            <div>Server total · {ms(report.current.server)}</div>
          </>
        )}
        {compare &&
          (report.previous ? (
            <>
              <div>
                First text ·{" "}
                {change(report.current.first, report.previous.first)}
              </div>
              <div>
                Browser total ·{" "}
                {change(report.current.total, report.previous.total)}
              </div>
              <div>
                Previous → latest completed reply. Differences do not establish
                a cache hit.
              </div>
            </>
          ) : (
            <div>
              Baseline recorded. Send another message with the same settings to
              compare.
            </div>
          ))}
        <div>
          Browser times run from send to the first nonblank answer chunk and to
          completion, including continuations. Server clocks start separately.
        </div>
      </details>
    ),
  };
}
