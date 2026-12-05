"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronsUp, Copy, DoorOpen, GripVertical, Info, MapPin, Phone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ConfirmAction, EmptyState, ErrorPanel, PendingButton, useOperation } from "@/components/common";
import { Snapshot, VideoPlayer } from "@/components/media";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useEndpoint, type API, type Gate, type Mode } from "@/lib/api";

const gateGrid = "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4";

function requestGateOpen(api: API, id: string) {
  return api(`/gates/${encodeURIComponent(id)}/open`, "POST");
}

function OpenAllGates({ api, gates, mode }: { api: API; gates: Gate[]; mode: Mode }) {
  const targets = [...new Map(gates.map((gate) => [gate.id, gate])).values()];
  const count = targets.length;
  const commands = count === 1 ? "open command" : "open commands";
  const service = mode === "demo" ? "The demo gateway" : "Intelpark";

  async function openAll() {
    const results = await Promise.allSettled(targets.map((gate) => requestGateOpen(api, gate.id)));
    const failed = targets.filter((_, index) => results[index].status === "rejected");
    const accepted = count - failed.length;
    if (failed.length > 0) {
      toast.error(`${service} accepted ${accepted} of ${count} ${commands}.`, {
        description: `No confirmation for ${failed.map((gate) => gate.name).join(", ")}.`,
      });
    } else {
      toast.success(`${service} accepted ${count === 1 ? "the open command" : `all ${count} ${commands}`}.`);
    }
  }

  return <ConfirmAction
    trigger={<Button variant="outline"><ChevronsUp />Open all gates</Button>}
    title="Open all gates?"
    description={`Send ${count} ${commands} to ${mode === "demo" ? "the demo gateway" : "Intelpark"} now?`}
    confirm="Open all gates"
    perform={openAll}
  />;
}

function GateView({ gate }: { gate: Gate }) {
  const [failed, setFailed] = useState(false);
  const preview = gate.preview!;
  return <Dialog onOpenChange={(open) => { if (!open) setFailed(false); }}>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" className="block h-auto w-full overflow-hidden p-0" aria-label={`View ${gate.name}`}>
        <AspectRatio ratio={16 / 9}>
          {preview.snapshot_url ? <Snapshot url={preview.snapshot_url} alt="" cover /> : <span className="grid size-full place-content-center">View live feed</span>}
        </AspectRatio>
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader><DialogTitle>{gate.name}</DialogTitle><DialogDescription>{gate.property_name}</DialogDescription></DialogHeader>
      {preview.live_url && !failed ? <VideoPlayer url={preview.live_url} label={`Live view of ${gate.name}`} onFailure={preview.snapshot_url ? () => setFailed(true) : undefined} /> :
        <div className="aspect-video overflow-hidden rounded-xl"><Snapshot url={preview.snapshot_url!} alt={`View of ${gate.name}`} /></div>}
    </DialogContent>
  </Dialog>;
}

function GateInfo({ phone, e164, name }: { phone: string; e164?: string; name: string }) {
  const operation = useOperation();
  const dial = e164 ?? phone.replace(/[\s().-]/g, "");
  return <Dialog>
    <DialogTrigger asChild><Button variant="outline" size="icon" aria-label={`Gate info for ${name}`} title="Gate info"><Info /></Button></DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>Call this number from a registered phone to open the gate.</DialogDescription>
      </DialogHeader>
      <div>
        <p className="text-sm text-muted-foreground">Gate phone number</p>
        <p className="select-all text-xl font-semibold tabular-nums break-all">{phone}</p>
      </div>
      <DialogFooter>
        <PendingButton pending={operation.pending} variant="outline" onClick={() => operation.run(async () => {
          if (!navigator.clipboard) { window.prompt("Copy gate phone number", phone); return; }
          try { await navigator.clipboard.writeText(phone); }
          catch { window.prompt("Copy gate phone number", phone); return; }
          toast.success("Phone number copied.");
        })}>{!operation.pending && <Copy />}Copy number</PendingButton>
        {/^[+]?\d+$/.test(dial) && <Button asChild><a href={`tel:${dial}`}><Phone />Call gate</a></Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function GateCard({ api, gate, mode, handle }: { api: API; gate: Gate; mode: Mode; handle?: ReactNode }) {
  const operation = useOperation();
  async function openGate() {
    await requestGateOpen(api, gate.id);
    toast.success(mode === "demo" ? "Demo gate command accepted." : "Intelpark accepted the open command.");
  }
  return <Card className="h-full gap-4">
    {gate.preview && <CardContent><GateView gate={gate} /></CardContent>}
    <CardHeader className="flex grow items-start justify-between gap-2">
      <div className="grid min-w-0 gap-2"><CardTitle className="wrap-anywhere">{gate.name}</CardTitle>
        <CardDescription className="flex items-start gap-2"><MapPin className="size-4 shrink-0" aria-hidden="true" />{gate.property_name}</CardDescription></div>
      {handle}
    </CardHeader>
    <CardFooter className="gap-2">
        {mode === "live" ? <ConfirmAction trigger={<Button className="flex-1"><ChevronsUp />Open gate</Button>} title={`Open ${gate.name}?`} description="This sends an opening command to Intelpark." confirm="Open gate" perform={openGate} /> :
          <PendingButton pending={operation.pending} className="flex-1" onClick={() => operation.run(openGate)}>{!operation.pending && <ChevronsUp />}Open gate</PendingButton>}
        {gate.phone && <GateInfo phone={gate.phone_display ?? gate.phone} e164={gate.phone_e164} name={gate.name} />}
    </CardFooter>
  </Card>;
}

function SortableGate({ api, gate, mode }: { api: API; gate: Gate; mode: Mode }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: gate.id });
  return <div ref={setNodeRef} className={isDragging ? "relative z-10" : undefined}
    style={{ transform: CSS.Transform.toString(transform), transition }}>
    <GateCard api={api} gate={gate} mode={mode} handle={<Button ref={setActivatorNodeRef} variant="ghost" size="icon-sm" type="button"
      className="touch-none cursor-grab active:cursor-grabbing" {...attributes} {...listeners} aria-label={`Reorder ${gate.name}`}><GripVertical /></Button>} />
  </div>;
}

function OrderedGates({ gates, api, mode }: { gates: Gate[]; api: API; mode: Mode }) {
  const [saved, setSaved] = useState<string[]>([]);
  const storageKey = `intelpark-gate-order-${mode}`;
  useEffect(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (Array.isArray(value)) setSaved(value.filter((id): id is string => typeof id === "string"));
    } catch { setSaved([]); }
  }, [storageKey]);
  const byId = new Map(gates.map((gate) => [gate.id, gate]));
  const order = [...new Set([...saved.filter((id) => byId.has(id)), ...byId.keys()])];
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  function reorder({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = order.indexOf(String(active.id));
    const to = order.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = arrayMove(order, from, to);
    setSaved(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { toast.info("Gate order changed for this session."); }
  }

  return gates.length === 1 ? <div className={gateGrid}><GateCard api={api} gate={gates[0]} mode={mode} /></div> :
    <DndContext id="gate-order" sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
      <SortableContext items={order} strategy={rectSortingStrategy}>
        <div className={gateGrid}>{order.map((id) => <SortableGate key={id} api={api} gate={byId.get(id)!} mode={mode} />)}</div>
      </SortableContext>
    </DndContext>;
}

function LoadingGates() {
  return <div className={gateGrid} role="status" aria-label="Loading gates" aria-busy="true">
    {Array.from({ length: 4 }, (_, index) => <Card key={index} className="gap-4" aria-hidden="true">
      <CardContent><Skeleton className="aspect-video w-full" /></CardContent>
      <CardHeader><Skeleton className="h-5 w-3/5" /><Skeleton className="h-3 w-2/5" /></CardHeader>
      <CardFooter><Skeleton className="h-9 w-full" /></CardFooter>
    </Card>)}
  </div>;
}

export function Gates({ api, mode }: { api: API; mode: Mode }) {
  const gates = useEndpoint<{ gates: Gate[] }>(api, "/gates", 13 * 60 * 1000);
  if (!gates.data) {
    return gates.error ? <ErrorPanel error={gates.error} retry={() => void gates.mutate()} /> : <LoadingGates />;
  }
  const items = gates.data.gates;
  return <>
    {items.length > 0 ? <>
      <div className="mb-3">
        <OpenAllGates api={api} gates={items} mode={mode} />
      </div>
      <OrderedGates key={mode} api={api} gates={items} mode={mode} />
    </> : <EmptyState icon={DoorOpen} title="No gates assigned" />}
    {gates.error && <p className="mt-3 text-sm text-muted-foreground" role="status">Couldn’t refresh the gate list. Showing the last loaded data.</p>}
  </>;
}
