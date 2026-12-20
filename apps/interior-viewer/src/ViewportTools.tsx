// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import type { CameraBookmark, Experience, MeasureResult, SectionAxis, SectionState } from "@gloaminglegend/runtime";

const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export interface ViewportToolsProps {
  experience: Experience | null;
  bookmarks: CameraBookmark[];
  section: SectionState;
  measureResult: MeasureResult | null;
  onBookmarksChange: (bookmarks: CameraBookmark[]) => void;
  onSectionChange: (section: SectionState) => void;
  onMeasureResult: (result: MeasureResult | null) => void;
}

export function ViewportTools(props: ViewportToolsProps) {
  const { experience, bookmarks, section, measureResult } = props;
  const [measuring, setMeasuring] = useState(false);

  useEffect(() => {
    if (measureResult) setMeasuring(false);
  }, [measureResult]);

  const save = (slot: number) => {
    if (!experience) return;
    const bookmark = experience.viewport.captureBookmark(slot);
    props.onBookmarksChange([...bookmarks.filter((item) => item.slot !== slot), bookmark]
      .sort((left, right) => left.slot - right.slot));
  };

  const apply = (slot: number) => {
    const bookmark = bookmarks.find((item) => item.slot === slot);
    if (experience && bookmark) experience.viewport.applyBookmark(bookmark);
  };

  const toggleMeasure = () => {
    if (!experience) return;
    if (measuring) {
      experience.viewport.cancelMeasure();
      setMeasuring(false);
      return;
    }
    props.onMeasureResult(null);
    experience.viewport.beginMeasure();
    setMeasuring(true);
  };

  const updateSection = (patch: Partial<SectionState>) => {
    const next = { ...section, ...patch };
    props.onSectionChange(next);
    experience?.viewport.setSection(next);
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const digit = Number(event.code.replace("Digit", ""));
      if (!Number.isInteger(digit) || digit < 1 || digit > 9) return;
      if (event.ctrlKey && event.altKey) {
        event.preventDefault();
        save(digit);
      } else if (event.altKey && !event.ctrlKey) {
        event.preventDefault();
        apply(digit);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  return (
    <div className="viewport-tools" data-testid="viewport-tools">
      <div className="tool-group" aria-label="Camera bookmarks">
        <span className="tool-label">VIEW</span>
        {SLOTS.map((slot) => {
          const saved = bookmarks.some((item) => item.slot === slot);
          return (
            <button
              key={slot}
              type="button"
              className={`tool-slot${saved ? " is-saved" : ""}`}
              data-testid={`bookmark-${slot}`}
              title={saved ? `调用书签 ${slot}（Alt+${slot}）` : `保存书签 ${slot}（Ctrl+Alt+${slot}）`}
              onClick={() => (saved ? apply(slot) : save(slot))}
            >
              {slot}
            </button>
          );
        })}
      </div>

      <div className="tool-group" aria-label="Measurement">
        <button
          type="button"
          className={`tool-button${measuring ? " is-active" : ""}`}
          data-testid="measure-toggle"
          aria-pressed={measuring}
          onClick={toggleMeasure}
        >
          MEASURE
        </button>
        <span className="tool-readout" data-testid="measure-result">
          {measureResult ? `${measureResult.distance.toFixed(3)} m` : "—"}
        </span>
      </div>

      <div className="tool-group" aria-label="Section plane">
        <button
          type="button"
          className={`tool-button${section.enabled ? " is-active" : ""}`}
          data-testid="section-toggle"
          aria-pressed={section.enabled}
          onClick={() => updateSection({ enabled: !section.enabled })}
        >
          SECTION
        </button>
        {(["x", "y", "z"] as SectionAxis[]).map((axis) => (
          <button
            key={axis}
            type="button"
            className={`tool-slot${section.axis === axis ? " is-saved" : ""}`}
            data-testid={`section-axis-${axis}`}
            onClick={() => updateSection({ axis })}
          >
            {axis.toUpperCase()}
          </button>
        ))}
        <input
          className="tool-range"
          data-testid="section-offset"
          type="range"
          min={-10}
          max={10}
          step={0.1}
          value={section.offset}
          aria-label="Section offset"
          onChange={(event) => updateSection({ offset: Number(event.target.value) })}
        />
        <button
          type="button"
          className={`tool-slot${section.flip ? " is-saved" : ""}`}
          data-testid="section-flip"
          onClick={() => updateSection({ flip: !section.flip })}
        >
          FLIP
        </button>
      </div>
    </div>
  );
}