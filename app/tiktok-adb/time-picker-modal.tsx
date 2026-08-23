"use client";

import { useEffect, useState } from "react";
import { ModalFrame } from "../shared-modals";
import styles from "./tiktok-adb.module.css";

type TimePickerModalProps = {
  open: boolean;
  initialValue: string; // "HH:MM"
  onCancel: () => void;
  onConfirm: (value: string) => void;
};

const MINUTE_VALUES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const HOUR_OUTER = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // matches a 12-hour dial face
const HOUR_INNER = [0, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]; // 24h inner ring, Android-style

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function polarPosition(index: number, count: number, radiusPct: number) {
  const angle = (index / count) * 2 * Math.PI - Math.PI / 2;
  return { left: `${50 + radiusPct * Math.cos(angle)}%`, top: `${50 + radiusPct * Math.sin(angle)}%` };
}

export function TimePickerModal({ open, initialValue, onCancel, onConfirm }: TimePickerModalProps) {
  const [hour, setHour] = useState(0);
  const [minute, setMinute] = useState(0);
  const [mode, setMode] = useState<"hour" | "minute">("hour");

  useEffect(() => {
    if (!open) return;
    const [h, m] = initialValue.split(":").map((n) => Number(n));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHour(Number.isFinite(h) ? h : 0);
    setMinute(Number.isFinite(m) ? m : 0);
    setMode("hour");
  }, [open, initialValue]);

  return (
    <ModalFrame open={open} title="เลือกเวลา" onClose={onCancel} className={styles.timePickerCard}>
      <div className={styles.timePickerBody}>
        <div className={styles.timePickerDisplay}>
          <button
            type="button"
            className={`${styles.timePickerSegment} ${mode === "hour" ? styles.timePickerSegmentActive : ""}`}
            onClick={() => setMode("hour")}
          >{pad(hour)}</button>
          <span className={styles.timePickerColon}>:</span>
          <button
            type="button"
            className={`${styles.timePickerSegment} ${mode === "minute" ? styles.timePickerSegmentActive : ""}`}
            onClick={() => setMode("minute")}
          >{pad(minute)}</button>
        </div>

        <div className={styles.timePickerDial}>
          <div className={styles.timePickerDialCenter} />
          {mode === "minute"
            ? MINUTE_VALUES.map((v, i) => {
                const pos = polarPosition(i, MINUTE_VALUES.length, 42);
                return (
                  <button
                    key={v}
                    type="button"
                    className={`${styles.timePickerDialValue} ${v === minute ? styles.timePickerDialValueActive : ""}`}
                    style={pos}
                    onClick={() => setMinute(v)}
                  >{pad(v)}</button>
                );
              })
            : (
              <>
                {HOUR_OUTER.map((v, i) => {
                  const pos = polarPosition(i, HOUR_OUTER.length, 42);
                  return (
                    <button
                      key={v}
                      type="button"
                      className={`${styles.timePickerDialValue} ${v === hour ? styles.timePickerDialValueActive : ""}`}
                      style={pos}
                      onClick={() => { setHour(v); setMode("minute"); }}
                    >{v}</button>
                  );
                })}
                {HOUR_INNER.map((v, i) => {
                  const pos = polarPosition(i, HOUR_INNER.length, 24);
                  return (
                    <button
                      key={v}
                      type="button"
                      className={`${styles.timePickerDialValue} ${styles.timePickerDialValueInner} ${v === hour ? styles.timePickerDialValueActive : ""}`}
                      style={pos}
                      onClick={() => { setHour(v); setMode("minute"); }}
                    >{pad(v)}</button>
                  );
                })}
              </>
            )}
        </div>

        <p className={styles.timePickerHint}>แตะช่วงหรือตัวเลขด้านบนเพื่อเปลี่ยนค่า</p>

        <button
          type="button"
          className={styles.timePickerNowBtn}
          onClick={() => {
            const now = new Date();
            onConfirm(`${pad(now.getHours())}:${pad(now.getMinutes())}`);
          }}
        >โพสต์ตอนนี้</button>

        <div className={styles.timePickerActions}>
          <button type="button" className={styles.timePickerCancel} onClick={onCancel}>ยกเลิก</button>
          <button
            type="button"
            className={styles.timePickerConfirm}
            onClick={() => onConfirm(`${pad(hour)}:${pad(minute)}`)}
          >ยืนยันเวลา</button>
        </div>
      </div>
    </ModalFrame>
  );
}
