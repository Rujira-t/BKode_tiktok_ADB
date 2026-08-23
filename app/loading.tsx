import styles from "./loading.module.css";

// vinext's app/loading.tsx convention — the Suspense fallback shown while the app boots
// (before any real page has hydrated). Replaces vinext's own generic default splash with a
// branded one — per explicit user pick ("แบบที่ 1 — Minimal Pulse") out of 4 design options.
export default function Loading() {
  return (
    <div className={styles.stage}>
      <div className={styles.center}>
        <div className={styles.badge}>
          <svg className={styles.icon} viewBox="0 0 24 24" fill="white"><path d="M8 5v14l11-7z" /></svg>
        </div>
        <div className={styles.wordmark}>BLUE <span className={styles.cyan}>VIRAL</span></div>
        <div className={styles.line} />
        <div className={styles.status}>
          กำลังเปิด Blue Viral
          <span className={styles.dots}><span>.</span><span>.</span><span>.</span></span>
        </div>
      </div>
    </div>
  );
}
