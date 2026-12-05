"use client";

import { CalendarClock, Camera as CameraIcon, CameraOff, Download, Image, Play, Square, Video } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, ErrorPanel, Field, LoadingRows, PendingButton, useOperation } from "@/components/common";
import { Snapshot, VideoPlayer } from "@/components/media";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { download, errorMessage, localDateTime, useEndpoint, type API, type Camera, type Media, type Recording } from "@/lib/api";

function MediaView({ api, path, title, kind }: { api: API; path: string; title: string; kind: "live" | "snapshot" | "recording" }) {
  const media = useEndpoint<Media>(api, path);
  const expires = media.data?.expires_at;
  const refresh = media.mutate;
  useEffect(() => {
    if (!expires) return;
    const timer = window.setTimeout(() => { void refresh().catch(() => {}); }, Math.max(1000, expires * 1000 - Date.now() - 5000));
    return () => window.clearTimeout(timer);
  }, [expires, refresh]);
  if (!media.data) return media.error ? <ErrorPanel error={media.error} retry={() => void refresh()} /> :
    <Skeleton className="aspect-video w-full" role="status" aria-label="Loading camera media" />;
  return kind === "snapshot" ? <div className="aspect-video overflow-hidden rounded-xl"><Snapshot url={media.data.url} alt={`${title} snapshot`} /></div> :
    <VideoPlayer url={media.data.url} label={title} archive={kind === "recording"} onSaveFrame />;
}

type Selection = { kind: "live" | "snapshot" | "recording"; path: string };

function CameraDetail({ api, camera }: { api: API; camera: Camera }) {
  const [selection, setSelection] = useState<Selection>();
  const [recordings, setRecordings] = useState<Recording[] | undefined>();
  const [problem, setProblem] = useState<string>();
  const [now] = useState(() => Date.now());
  const search = useOperation();
  const archive = useOperation();
  const title = camera.name || camera.id;
  const base = `/cameras/${encodeURIComponent(camera.id)}`;
  const select = (kind: "live" | "snapshot" | "recording", query = "") => setSelection({ kind, path: `${base}/${kind}${query}` });

  async function fetchClip(query: string) {
    const { url } = await api<Media>(`${base}/clip${query}`);
    download(url, "intelpark-clip.mp4");
  }

  function submitTimes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const from = Math.floor(new Date(String(values.get("from"))).valueOf() / 1000);
    const to = Math.floor(new Date(String(values.get("to"))).valueOf() / 1000);
    const query = `?${new URLSearchParams({ from: String(from), to: String(to) })}`;
    if (event.nativeEvent instanceof SubmitEvent && (event.nativeEvent.submitter as HTMLButtonElement | null)?.value === "clip") {
      void archive.run(() => fetchClip(query));
      return;
    }
    setProblem(undefined);
    void search.run(async () => {
      const response = await api<{ recordings: { ranges?: Recording[] }[] }>(`${base}/recordings${query}`);
      setRecordings(response.recordings.flatMap((item) => item.ranges || []));
    }, (error) => { setProblem(errorMessage(error)); });
  }

  return <Card>
    <CardHeader><CardTitle className="wrap-anywhere">{title}</CardTitle>{camera.property_name && <p className="text-sm text-muted-foreground">{camera.property_name}</p>}</CardHeader>
    <CardContent className="grid gap-5">
      {selection ? <MediaView key={selection.path} api={api} {...selection} title={title} /> :
        <div className="grid aspect-video place-content-center justify-items-center gap-2 rounded-xl bg-muted px-4 text-center text-sm text-muted-foreground"><Video aria-hidden="true" className="size-7" />Select live video or a recording</div>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => select("live")} disabled={!camera.has_video}><Play />Play live</Button>
        <Button variant="outline" onClick={() => select("snapshot")} disabled={!camera.has_snapshot}><Image />Show snapshot</Button>
        {selection && <Button variant="ghost" onClick={() => setSelection(undefined)}><Square />Stop</Button>}
      </div>
      {camera.has_video && <form className="grid gap-4 border-t pt-5" onSubmit={submitTimes}>
        <h3 className="flex items-center gap-2 font-semibold"><CalendarClock aria-hidden="true" className="size-4" />Recording history</h3>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Field id="recordings-from" label="From"><Input id="recordings-from" name="from" type="datetime-local" defaultValue={localDateTime(new Date(now - 3600000))} required /></Field>
          <Field id="recordings-to" label="To"><Input id="recordings-to" name="to" type="datetime-local" defaultValue={localDateTime(new Date(now))} required /></Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <PendingButton type="submit" variant="outline" pending={search.pending}>Find recordings</PendingButton>
          <PendingButton type="submit" value="clip" variant="outline" pending={archive.pending}>{!archive.pending && <Download />}Download selected range</PendingButton>
        </div>
        {problem && <p className="text-sm text-destructive" role="alert">{problem}</p>}
        {search.pending ? <LoadingRows label="Loading recordings" count={2} /> : recordings && (recordings.length ? <ul className="divide-y">
          {recordings.map((item, index) => {
            const duration = Math.min(Number(item.duration), 86400);
            const query = `?${new URLSearchParams({ from: String(item.from), to: String(Number(item.from) + duration) })}`;
            return <li key={`${item.from}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div><p className="text-sm font-semibold">{new Date(item.from * 1000).toLocaleString()}</p><p className="text-xs text-muted-foreground">{duration} seconds</p></div>
              <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" type="button" onClick={() => select("recording", query)}>Play</Button>
                <PendingButton variant="outline" size="sm" type="button" pending={archive.pending} onClick={() => archive.run(() => fetchClip(query))}>Download clip</PendingButton></div>
            </li>;
          })}
        </ul> : <p className="text-sm text-muted-foreground">No recordings found in this time range.</p>)}
      </form>}
    </CardContent>
  </Card>;
}

export function Cameras({ api }: { api: API }) {
  const cameras = useEndpoint<{ cameras: Camera[] }>(api, "/cameras");
  const [selected, setSelected] = useState<string>();
  if (!cameras.data) return cameras.error ? <ErrorPanel error={cameras.error} retry={() => void cameras.mutate()} /> :
    <div className="grid gap-4 md:grid-cols-[minmax(160px,1fr)_minmax(0,3fr)]"><LoadingRows label="Loading cameras" /><Skeleton className="aspect-video w-full" /></div>;
  const list = cameras.data.cameras;
  const camera = list.find((item) => item.id === selected) || list[0];
  if (!camera) return <div className="grid gap-4"><EmptyState icon={CameraOff} title="No cameras assigned" description="Gate snapshots can still be available on the Gates tab." /><Button variant="outline" className="justify-self-start" asChild><a href="#gates">View gates</a></Button></div>;
  return <div className="grid items-start gap-4 md:grid-cols-[minmax(170px,1fr)_minmax(0,3fr)]">
    <Card><CardHeader><CardTitle>Camera list</CardTitle></CardHeader><CardContent className="grid gap-1">
      {list.map((item) => <Button key={item.id} variant={camera.id === item.id ? "secondary" : "ghost"} aria-pressed={camera.id === item.id} onClick={() => setSelected(item.id)} className="h-auto min-h-9 justify-start whitespace-normal text-left"><CameraIcon />{item.name || item.id}</Button>)}
    </CardContent></Card>
    <CameraDetail key={camera.id} api={api} camera={camera} />
  </div>;
}
