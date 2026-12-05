"use client";

import { Bell, Check, Copy, Plus, Ticket, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ConfirmAction, EmptyState, ErrorPanel, Field, LoadingRows, PendingButton, useOperation } from "@/components/common";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { errorMessage, localDateTime, useEndpoint, type API, type Notice, type Pass, type Property } from "@/lib/api";

async function sharePass(text: string) {
  if (navigator.share) {
    try { await navigator.share({ text }); }
    catch (error) { if (!(error instanceof DOMException) || error.name !== "AbortError") throw error; }
  } else if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    toast.success("Pass message copied.");
  } else window.prompt("Copy the pass message", text);
}

function PassForm({ api, properties, onSaved }: { api: API; properties: Property[]; onSaved: () => void }) {
  const [propertyId, setPropertyId] = useState(String(properties[0]?.id ?? ""));
  const [today] = useState(() => localDateTime().slice(0, 10));
  const [problem, setProblem] = useState<string>();
  const operation = useOperation();
  const property = properties.find((value) => String(value.id) === propertyId) || properties[0];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setProblem(undefined);
    void operation.run(async () => {
      const result = await api<{ successInfo?: string }>("/passes", "POST", values);
      (form.elements.namedItem("phone") as HTMLInputElement).value = "";
      const plate = form.elements.namedItem("carNumber") as HTMLInputElement | null;
      if (plate) plate.value = "";
      onSaved();
      toast.success(result.successInfo || "Guest pass created.");
    }, (error) => setProblem(errorMessage(error)));
  }
  return <form className="grid gap-4" onSubmit={submit}>
    <Field id="pass-property" label="Property"><NativeSelect id="pass-property" name="objectId" className="w-full" value={String(property?.id ?? "")} required onChange={(event) => setPropertyId(event.target.value)}>
      {properties.map((item) => <NativeSelectOption value={String(item.id)} key={item.id}>{item.name}</NativeSelectOption>)}
    </NativeSelect></Field>
    {property?.addPassNote && <p className="text-sm text-muted-foreground">{property.addPassNote}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id="pass-start" label="Starts"><Input id="pass-start" name="from" type="date" defaultValue={today} required /></Field>
      <Field id="pass-end" label="Ends"><Input id="pass-end" name="to" type="date" defaultValue={today} required /></Field>
    </div>
    <Field id="pass-amount" label="Number of uses"><Input id="pass-amount" name="amount" type="number" min="1" defaultValue="1" required /></Field>
    <Field id="guest-phone" label="Guest phone (optional)"><Input id="guest-phone" name="phone" type="tel" placeholder="+7 (999) 123-45-67" maxLength={48} /></Field>
    {Number(property?.carNumberPassAllowed) === 1 && <Field id="guest-plate" label="License plate (optional)"><Input id="guest-plate" name="carNumber" maxLength={16} autoComplete="off" /></Field>}
    {problem && <Alert variant="destructive"><AlertDescription>{problem}</AlertDescription></Alert>}
    <PendingButton type="submit" pending={operation.pending} className="justify-self-start">{!operation.pending && <Plus />}Create guest pass</PendingButton>
  </form>;
}

function PassRow({ api, pass, refresh }: { api: API; pass: Pass; refresh: () => void }) {
  const sharing = useOperation();
  const details = [pass.from && `${pass.from} to ${pass.to || pass.from}`, pass.phone, pass.carNumber, pass.note].filter(Boolean).join(" · ");
  return <li className="flex flex-wrap items-center justify-between gap-3 py-4">
    <div className="min-w-0 flex-1 basis-36">
      <div className="flex flex-wrap items-center gap-2"><p className="font-semibold wrap-anywhere">{pass.objectName || "Guest pass"}</p>
        {pass.code && <Badge variant="secondary" className="font-mono tracking-wider">{pass.code}</Badge>}</div>
      {details && <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">{details}</p>}
    </div>
    <div className="flex flex-wrap gap-2">
      {pass.smsTemplate && <PendingButton variant="outline" size="sm" pending={sharing.pending} onClick={() => sharing.run(() => sharePass(pass.smsTemplate!))}><Copy />Share</PendingButton>}
      <ConfirmAction trigger={<Button variant="outline" size="sm"><Trash2 />Delete</Button>} title="Delete this guest pass?" description="This removes the pass from your Intelpark account." confirm="Delete pass" danger perform={async () => {
        await api(`/passes/${encodeURIComponent(pass.id)}`, "DELETE");
        refresh();
        toast.success("Guest pass deleted.");
      }} />
    </div>
  </li>;
}

export function Passes({ api }: { api: API }) {
  const passes = useEndpoint<{ passes: Pass[] }>(api, "/passes");
  const properties = useEndpoint<{ properties: Property[] }>(api, "/properties");
  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
    <Card>
      <CardHeader><CardTitle>Create a pass</CardTitle></CardHeader>
      <CardContent>{!properties.data ? (properties.error ? <ErrorPanel error={properties.error} retry={() => void properties.mutate()} /> : <LoadingRows label="Loading pass form" count={3} />) :
        properties.data.properties.length ? <PassForm api={api} properties={properties.data.properties} onSaved={() => void passes.mutate()} /> : <p className="text-sm text-muted-foreground">A linked property is required to create a pass.</p>}</CardContent>
    </Card>
    <section aria-label="Issued passes">
      {!passes.data ? (passes.error ? <ErrorPanel error={passes.error} retry={() => void passes.mutate()} /> : <LoadingRows label="Loading guest passes" />) :
        passes.data.passes.length ? <Card className="gap-0 px-5"><CardHeader className="px-0"><CardTitle>Issued passes</CardTitle></CardHeader><ul className="divide-y">
          {passes.data.passes.map((item) => <PassRow key={item.id} api={api} pass={item} refresh={() => void passes.mutate()} />)}
        </ul></Card> : <EmptyState icon={Ticket} title="No guest passes" description="Create a pass to provide temporary gate access." />}
    </section>
  </div>;
}

function NoticeRow({ api, item, refresh }: { api: API; item: Notice; refresh: () => void }) {
  const read = [true, 1, "1"].includes(item.viewed ?? false);
  const operation = useOperation();
  const path = `/notifications/${encodeURIComponent(item.notificationId)}`;
  return <li className="grid gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_auto]">
    <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold wrap-anywhere">{item.title || "Notification"}</h3>{!read && <Badge variant="secondary">Unread</Badge>}</div>
      {(item.objectName || item.created) && <p className="mt-1 text-xs text-muted-foreground">{[item.objectName, item.created].filter(Boolean).join(" · ")}</p>}
      {item.notification && <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-muted-foreground wrap-anywhere">{item.notification}</p>}</div>
    <div className="flex flex-wrap items-start gap-2">
      {!read && <PendingButton pending={operation.pending} variant="outline" size="sm" onClick={() => operation.run(async () => { await api(`${path}/read`, "PUT"); refresh(); })}><Check />Mark read</PendingButton>}
      <ConfirmAction trigger={<Button variant="ghost" size="sm"><Trash2 />Delete</Button>} title="Delete this notification?" description="This message will be removed from your Intelpark account." confirm="Delete notification" danger perform={async () => {
        await api(path, "DELETE");
        refresh();
        toast.success("Notification deleted.");
      }} />
    </div>
  </li>;
}

export function Notices({ api }: { api: API }) {
  const notices = useEndpoint<{ notifications: Notice[] }>(api, "/notifications");
  if (!notices.data) return notices.error ? <ErrorPanel error={notices.error} retry={() => void notices.mutate()} /> : <LoadingRows label="Loading notifications" />;
  if (!notices.data.notifications.length) return <EmptyState icon={Bell} title="No notifications found" />;
  return <Card className="py-0"><ul className="divide-y px-5">
    {notices.data.notifications.map((item) => <NoticeRow key={item.notificationId} api={api} item={item} refresh={() => void notices.mutate()} />)}
  </ul></Card>;
}
