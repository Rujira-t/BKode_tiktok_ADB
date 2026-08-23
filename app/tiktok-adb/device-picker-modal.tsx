"use client";

import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { ModalFrame } from "../shared-modals";
import styles from "./tiktok-adb.module.css";

type DeviceRow = { serial: string; state: "device" | "unauthorized" | "offline"; model: string | null };

type DeviceMultiPickerModalProps = {
  open: boolean;
  devices: (DeviceRow & { selected: boolean })[];
  onCancel: () => void;
  onConfirm: (serials: string[]) => void;
};

// Same picker UI as DevicePickerModal but checkbox-style multi-select with an OK step —
// lets the Settings modal's device pill open a picker without needing the main page's own
// device chip list, which sits behind the modal overlay and isn't reachable while it's open.
export function DeviceMultiPickerModal({ open, devices, onCancel, onConfirm }: DeviceMultiPickerModalProps) {
  const [draft, setDraft] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(new Set(devices.filter((d) => d.selected).map((d) => d.serial)));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(serial: string) {
    setDraft((prev) => {
      const next = new Set(prev);
      if (next.has(serial)) next.delete(serial); else next.add(serial);
      return next;
    });
  }

  return (
    <ModalFrame open={open} title="เลือกอุปกรณ์ (เลือกได้หลายเครื่อง)" onClose={onCancel} className={styles.targetModalCard}>
      <div className={styles.targetBody}>
        <div className={styles.targetSectionHead}>
          <span>อุปกรณ์ที่พบ</span>
          <span>{draft.size} เครื่อง</span>
        </div>
        <div className={styles.targetList}>
          {devices.length === 0 && <div className={styles.targetEmpty}>ไม่พบอุปกรณ์ — เชื่อม USB แล้วกด Refresh ที่หน้าหลัก</div>}
          {devices.map((device) => (
            <button
              key={device.serial}
              type="button"
              className={`${styles.targetRow} ${draft.has(device.serial) ? styles.targetRowActive : ""}`}
              onClick={() => toggle(device.serial)}
            >
              <span className={styles.targetRowTitle}>{device.model || device.serial}</span>
              <span className={styles.targetRowMeta}>{device.state === "device" ? "พร้อมใช้งาน" : device.state}</span>
              {draft.has(device.serial) && <CheckCircle2 size={15} />}
            </button>
          ))}
        </div>
        <div className={styles.targetActions}>
          <button type="button" className={styles.miniBtn} onClick={() => setDraft(new Set(devices.map((d) => d.serial)))}>เลือกทั้งหมด</button>
          <button type="button" className={styles.miniBtn} onClick={() => setDraft(new Set())}>ล้าง</button>
        </div>
        <div className={styles.targetActions}>
          <button type="button" className={styles.timePickerCancel} onClick={onCancel}>ยกเลิก</button>
          <button type="button" className={styles.timePickerConfirm} onClick={() => onConfirm([...draft])}>ตกลง</button>
        </div>
      </div>
    </ModalFrame>
  );
}
