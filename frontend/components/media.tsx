"use client";

import { ImageOff, RotateCw, VideoOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { download } from "@/lib/api";

const SNAPSHOT_INTERVAL = 5_000;

export function Snapshot({ url, alt, cover = false, refresh = true }: { url: string; alt: string; cover?: boolean; refresh?: boolean }) {
  const [images, setImages] = useState<{ shown?: string; next?: string; unavailable?: boolean }>({});
  useEffect(() => {
    function update() {
      if (document.hidden) return;
      const image = new URL(url, location.origin);
      if (refresh) image.searchParams.set("t", String(Date.now()));
      setImages((current) => current.next ? current : { ...current, next: image.href });
    }
    update();
    if (!refresh) return;
    const timer = window.setInterval(update, SNAPSHOT_INTERVAL);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [url, refresh]);

  return <div className="relative size-full overflow-hidden bg-muted" aria-busy={!images.shown && !images.unavailable}>
    {!images.shown && !images.unavailable && <Skeleton className="absolute inset-0 rounded-none" aria-label="Loading snapshot" role="status" />}
    {[images.shown, images.next].filter((source, i, values) => source && values.indexOf(source) === i).map((source) =>
      // A regular image preserves the short-lived, same-origin gateway URL.
      // eslint-disable-next-line @next/next/no-img-element
      <img key={source} src={source} alt={source === images.shown ? alt : ""} decoding="async"
        className={`absolute inset-0 size-full ${cover ? "object-cover" : "object-contain"} ${source === images.shown ? "opacity-100" : "opacity-0"}`}
        onLoad={() => setImages((current) => current.next === source ? { shown: source } : current)}
        onError={() => setImages((current) => current.next === source ? { shown: current.shown, unavailable: true } : current)} />)}
    {images.unavailable && (images.shown ?
      <Badge variant="secondary" className="absolute bottom-2 left-2" role="status">Showing the last snapshot</Badge> :
      <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 p-4 text-center text-sm text-muted-foreground"><ImageOff className="size-6" aria-hidden="true" />Preview unavailable</div>)}
  </div>;
}

export function VideoPlayer({ url, label, archive = false, onFailure, onSaveFrame }: {
  url: string; label: string; archive?: boolean; onFailure?: () => void; onSaveFrame?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const position = useRef(0);
  const failure = useRef(onFailure);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { failure.current = onFailure; }, [onFailure]);
  useEffect(() => {
    const video = ref.current!;
    let hls: Hls | undefined;
    let active = true;
    setState("loading");
    const ready = () => { if (active) setState("ready"); };
    const failed = () => {
      if (!active) return;
      setState("error");
      failure.current?.();
    };
    const buffer = () => { if (active) setState("loading"); };
    function begin() {
      if (archive && position.current > 0 && position.current < video.duration) video.currentTime = position.current;
      video.play().catch(() => {});
    }
    video.addEventListener("loadedmetadata", begin);
    video.addEventListener("canplay", ready);
    video.addEventListener("waiting", buffer);
    video.addEventListener("error", failed);
    import("hls.js").then(({ default: Player }) => {
      if (!active) return;
      if (Player.isSupported()) {
        hls = new Player();
        hls.on(Player.Events.ERROR, (_event, data) => { if (data.fatal) failed(); });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
      } else failed();
    }).catch(failed);
    return () => {
      active = false;
      if (video.currentTime > 0) position.current = video.currentTime;
      for (const [event, listener] of [["loadedmetadata", begin], ["canplay", ready], ["waiting", buffer], ["error", failed]] as const) video.removeEventListener(event, listener);
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [url, archive, attempt]);

  function saveFrame() {
    const video = ref.current;
    if (!video?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    download(canvas.toDataURL("image/jpeg"), "intelpark-frame.jpg");
  }
  return <div>
    <div className="relative aspect-video overflow-hidden rounded-xl bg-muted" aria-busy={state === "loading"}>
      <video ref={ref} controls playsInline muted={!archive} preload="metadata" aria-label={label} className="size-full object-contain" />
      {state === "loading" && <Skeleton className="pointer-events-none absolute inset-0 rounded-none" role="status" aria-label="Buffering video" />}
      {state === "error" && <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 bg-muted p-5 text-center text-foreground">
        <VideoOff className="size-6" aria-hidden="true" /><p>Video unavailable</p>
        <Button size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}><RotateCw />Try again</Button>
      </div>}
    </div>
    {onSaveFrame && <Button variant="outline" size="sm" disabled={state !== "ready"} className="mt-3" onClick={saveFrame}>Save frame</Button>}
  </div>;
}
