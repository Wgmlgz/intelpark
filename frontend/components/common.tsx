"use client";

import { AlertCircle, LoaderCircle, RotateCw, type LucideIcon } from "lucide-react";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";

export function useOperation() {
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  async function run(work: () => Promise<void>, onError: (error: unknown) => void = (error) => { toast.error(errorMessage(error)); }) {
    if (running.current) return;
    running.current = true;
    setPending(true);
    try { await work(); }
    catch (error) { onError(error); }
    finally { running.current = false; setPending(false); }
  }
  return { pending, run };
}

export function PendingButton({ pending, disabled, children, ...props }: ComponentProps<typeof Button> & { pending?: boolean }) {
  return <Button {...props} disabled={disabled || pending} aria-busy={pending}>
    {pending && <LoaderCircle aria-hidden="true" className="animate-spin" />}{children}
  </Button>;
}

export function ConfirmAction({ trigger, title, description, confirm, perform, danger = false }: {
  trigger: ReactNode; title: string; description: string; confirm: string; perform: () => Promise<void>; danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const operation = useOperation();
  return <AlertDialog open={open} onOpenChange={(value) => { if (!operation.pending) setOpen(value); }}>
    <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={operation.pending}>Cancel</AlertDialogCancel>
        <PendingButton pending={operation.pending} variant={danger ? "destructive" : "default"} onClick={() => operation.run(async () => { await perform(); setOpen(false); })}>{confirm}</PendingButton>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

export function ErrorPanel({ error, retry }: { error: unknown; retry?: () => void }) {
  return <Alert variant="destructive">
    <AlertCircle aria-hidden="true" /><AlertTitle>Unable to load</AlertTitle>
    <AlertDescription>
      <p>{errorMessage(error)}</p>
      {retry && <Button variant="outline" size="sm" className="mt-2" onClick={retry}><RotateCw />Try again</Button>}
    </AlertDescription>
  </Alert>;
}

export function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description?: string }) {
  return <Card><CardContent className="flex min-h-46 flex-col items-center justify-center gap-3 p-7 text-center">
    <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
    <div><p className="font-semibold">{title}</p>{description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}</div>
  </CardContent></Card>;
}

export function LoadingRows({ label, count = 3 }: { label: string; count?: number }) {
  return <Card role="status" aria-label={label} aria-busy="true"><div className="divide-y px-5">
    {Array.from({ length: count }, (_, index) => <div key={index} className="flex items-center justify-between gap-5 py-5" aria-hidden="true">
      <div className="grid flex-1 gap-2"><Skeleton className="h-4 w-2/5" /><Skeleton className="h-3 w-3/5" /></div><Skeleton className="h-8 w-21" />
    </div>)}
  </div></Card>;
}

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div className="grid gap-2"><Label htmlFor={id}>{label}</Label>{children}</div>;
}
