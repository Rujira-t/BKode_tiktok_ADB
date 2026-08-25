"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { type AuthUser, getToken } from "../lib/client/auth";
import { localBridgeFetch } from "../lib/client/local-bridge";

type Announcement = {
  id: string;
  title?: string;
  body?: string;
  type?: string;
  placement?: string;
  audience?: string;
  imageUrl?: string;
  imageRatio?: string;
  showOnce?: boolean;
};

const STORAGE_PREFIX = "blueviral.announcement.hidden";
const ADMIN_API_BASE = String(process.env.NEXT_PUBLIC_FLOWBLUE_ADMIN_API_URL || "http://127.0.0.1:3100").replace(/\/+$/, "");

function normalizeAnnouncement(item: Announcement): Announcement {
  const imageUrl = String(item.imageUrl || "").trim();
  return {
    ...item,
    imageUrl: imageUrl.startsWith("/") ? `${ADMIN_API_BASE}${imageUrl}` : imageUrl,
  };
}

async function readAnnouncements(response: Response) {
  const payload = await response.json() as { ok?: boolean; announcements?: Announcement[]; error?: string };
  if (!response.ok || !payload.ok || !Array.isArray(payload.announcements)) {
    throw new Error(payload.error || "โหลดประกาศไม่สำเร็จ");
  }
  return payload.announcements.map(normalizeAnnouncement);
}

async function fetchAnnouncements(token: string) {
  try {
    const response = await localBridgeFetch("/api/auth/announcements", {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    return await readAnnouncements(response);
  } catch {
    const response = await fetch(`${ADMIN_API_BASE}/api/client/announcements`, { cache: "no-store" });
    return readAnnouncements(response);
  }
}

function sessionMarker(user: AuthUser) {
  const token = getToken() || "";
  return `${user.username}:${token.length}:${token.slice(0, 8)}:${token.slice(-8)}`;
}

function storageKey(user: AuthUser, item: Announcement) {
  return `${STORAGE_PREFIX}.${sessionMarker(user)}.${item.id}`;
}

function canShow(item: Announcement) {
  const placement = String(item.placement || "modal").toLowerCase();
  return placement === "modal" || placement === "both";
}

export function AnnouncementPopup({ user }: { user: AuthUser }) {
  const [items, setItems] = useState<Announcement[]>([]);
  const [index, setIndex] = useState(0);
  const [closed, setClosed] = useState(false);
  const [hideAgain, setHideAgain] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const token = getToken();
      if (!token) return;
      try {
        const announcements = await fetchAnnouncements(token);
        if (cancelled) return;
        setClosed(false);
        setIndex(0);
        setItems(announcements.filter(canShow));
      } catch {
        if (!cancelled) setItems([]);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [user.id, user.username]);

  const visibleItems = useMemo(() => {
    if (closed) return [];
    return items.filter((item) => {
      if (typeof window === "undefined") return false;
      return !window.sessionStorage.getItem(storageKey(user, item));
    });
  }, [closed, items, user]);

  const activeIndex = Math.min(index, Math.max(visibleItems.length - 1, 0));
  const active = visibleItems[activeIndex] || null;

  useEffect(() => {
    setHideAgain(false);
  }, [activeIndex, active?.id]);

  useEffect(() => {
    if (index !== activeIndex) setIndex(activeIndex);
  }, [activeIndex, index]);

  if (!active) return null;

  const title = String(active.title || "").trim();
  const body = String(active.body || "").trim();
  const imageUrl = String(active.imageUrl || "").trim();
  const hasCopy = Boolean(title || body);

  function closeOnly() {
    setClosed(true);
  }

  function acknowledge() {
    const item = active;
    if (hideAgain && item && item.showOnce !== false && typeof window !== "undefined") {
      window.sessionStorage.setItem(storageKey(user, item), "1");
    }
    setClosed(true);
  }

  function move(delta: number) {
    if (visibleItems.length < 2) return;
    setIndex((current) => (current + delta + visibleItems.length) % visibleItems.length);
  }

  const hasMany = visibleItems.length > 1;

  return (
    <div className="bv-announcement-layer" role="presentation">
      <section
        className={`bv-announcement-popup ${imageUrl ? "has-image" : "no-image"} ${hasCopy ? "has-copy" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title || "ประกาศ"}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") move(-1);
          if (event.key === "ArrowRight") move(1);
          if (event.key === "Escape") closeOnly();
        }}
        tabIndex={-1}
      >
        <button type="button" className="bv-announcement-close" aria-label="ปิดประกาศ" onClick={closeOnly}>
          <X size={16} strokeWidth={2.2} />
        </button>
        {hasMany && (
          <>
            <button type="button" className="bv-announcement-nav prev" aria-label="ประกาศก่อนหน้า" onClick={() => move(-1)}>
              <ChevronLeft size={17} strokeWidth={2.4} />
            </button>
            <button type="button" className="bv-announcement-nav next" aria-label="ประกาศถัดไป" onClick={() => move(1)}>
              <ChevronRight size={17} strokeWidth={2.4} />
            </button>
          </>
        )}
        <div className="bv-announcement-visual">
          {imageUrl ? <img src={imageUrl} alt="" /> : <span className="bv-announcement-empty" aria-hidden="true" />}
          {hasCopy && (
            <div className="bv-announcement-copy">
              {title && <h2>{title}</h2>}
              {body && <p>{body}</p>}
            </div>
          )}
          {hasMany && (
            <div className="bv-announcement-dots" aria-label={`ประกาศ ${activeIndex + 1} จาก ${visibleItems.length}`}>
              {visibleItems.map((item, dotIndex) => (
                <button
                  key={item.id}
                  type="button"
                  className={dotIndex === activeIndex ? "active" : ""}
                  aria-label={`ดูประกาศลำดับที่ ${dotIndex + 1}`}
                  onClick={() => setIndex(dotIndex)}
                />
              ))}
            </div>
          )}
        </div>
        <footer className="bv-announcement-foot">
          {active.showOnce !== false ? (
            <label className="bv-announcement-check">
              <input type="checkbox" checked={hideAgain} onChange={(event) => setHideAgain(event.currentTarget.checked)} />
              <span>ไม่แสดงอีก</span>
            </label>
          ) : <span />}
          <button type="button" onClick={acknowledge}>รับทราบ</button>
        </footer>
      </section>
    </div>
  );
}
