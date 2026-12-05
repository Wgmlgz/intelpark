"use client";

import { Bell, Camera, DoorOpen, KeyRound, LockKeyhole, RefreshCw, Settings2, ShieldCheck, Ticket } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SWRConfig, useSWRConfig } from "swr";
import { AccountPage } from "@/components/account";
import { Cameras } from "@/components/cameras";
import { Field, PendingButton, useOperation } from "@/components/common";
import { Notices, Passes } from "@/components/reservations";
import { Gates } from "@/components/gates";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { createAPI, errorMessage, type Account, type Mode } from "@/lib/api";

const sections = {
  gates: { title: "Gates", description: "Open gates and view their previews.", icon: DoorOpen },
  cameras: { title: "Cameras", description: "Live feeds, snapshots, and available recordings.", icon: Camera },
  passes: { title: "Guest passes", description: "Create passes and manage access for guests.", icon: Ticket },
  notifications: { title: "Notifications", description: "Messages from Intelpark and your property.", icon: Bell },
  account: { title: "Account", description: "Manage your Intelpark login and device registration.", icon: Settings2 },
};
type Section = keyof typeof sections;
type Session = { token: string; account: Account };
const TOKEN_KEY = "intelpark-token";

function selectedSection(): Section {
  const hash = window.location.hash.slice(1);
  return Object.hasOwn(sections, hash) ? hash as Section : "gates";
}

function ConsoleSidebar({ page, unlocked, lock }: { page: Section; unlocked: boolean; lock: () => void }) {
  const { setOpenMobile } = useSidebar();
  return <Sidebar>
    <SidebarHeader>
      <SidebarMenu><SidebarMenuItem>
        <SidebarMenuButton size="lg" asChild>
          <a href={unlocked ? "#gates" : "#"} onClick={() => setOpenMobile(false)}><ShieldCheck /><span className="font-semibold">Intelpark</span></a>
        </SidebarMenuButton>
      </SidebarMenuItem></SidebarMenu>
    </SidebarHeader>
    <SidebarContent><SidebarGroup><SidebarGroupContent>
      <nav aria-label="Main"><SidebarMenu>
        {(Object.keys(sections) as Section[]).map((id) => {
          const { title, icon: Icon } = sections[id];
          const item = <><Icon aria-hidden="true" /><span>{title}</span></>;
          return <SidebarMenuItem key={id}>
            {unlocked ? <SidebarMenuButton isActive={page === id} asChild>
              <a href={`#${id}`} aria-current={page === id ? "page" : undefined} onClick={() => setOpenMobile(false)}>{item}</a>
            </SidebarMenuButton> : <SidebarMenuButton disabled>{item}</SidebarMenuButton>}
          </SidebarMenuItem>;
        })}
      </SidebarMenu></nav>
    </SidebarGroupContent></SidebarGroup></SidebarContent>
    {unlocked && <SidebarFooter><SidebarMenu><SidebarMenuItem>
      <SidebarMenuButton onClick={() => { setOpenMobile(false); lock(); }}><LockKeyhole /><span>Lock console</span></SidebarMenuButton>
    </SidebarMenuItem></SidebarMenu></SidebarFooter>}
  </Sidebar>;
}

function Shell({ children, mode, page, unlocked, lock }: { children: ReactNode; mode?: Mode; page: Section; unlocked: boolean; lock: () => void }) {
  return <SidebarProvider>
    <ConsoleSidebar page={page} unlocked={unlocked} lock={lock} />
    <SidebarInset id="main" className="min-w-0">
      <header className="flex h-14 items-center justify-between border-b px-4">
        <SidebarTrigger />
        {mode && <Badge variant={mode === "demo" ? "secondary" : "outline"}>{mode === "demo" ? "Demo mode" : "Live mode"}</Badge>}
      </header>
      <div className="w-full p-4 md:p-6">{children}</div>
    </SidebarInset>
  </SidebarProvider>;
}

function RefreshControl() {
  const { mutate } = useSWRConfig();
  const operation = useOperation();
  return <PendingButton pending={operation.pending} variant="outline" onClick={() => operation.run(async () => { await mutate((key) => typeof key === "string" && key.startsWith("/")); })}>
    {!operation.pending && <RefreshCw />}Refresh
  </PendingButton>;
}

function Unlock({ submit, previousError }: { submit: (token: string) => Promise<void>; previousError?: string }) {
  const operation = useOperation();
  const [problem, setProblem] = useState<string>();
  function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = String(new FormData(event.currentTarget).get("token") || "").trim();
    setProblem(undefined);
    void operation.run(() => submit(token), (error) => setProblem(errorMessage(error)));
  }
  const error = problem ?? previousError;
  return <div className="grid min-h-[65vh] place-items-center">
    <Card className="w-full max-w-md">
      <CardHeader>
        <h1 className="flex items-center gap-2 text-xl font-semibold"><KeyRound className="size-4" aria-hidden="true" />Unlock the console</h1>
        <CardDescription>Enter the gateway API token from your project’s <code>.env</code> file.</CardDescription>
      </CardHeader>
      <CardContent><form onSubmit={unlock} className="grid gap-4">
        <Field id="gateway-token" label="Gateway API token"><Input id="gateway-token" name="token" type="password" autoComplete="off" required disabled={operation.pending} aria-invalid={Boolean(error)} /></Field>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <PendingButton pending={operation.pending} type="submit" size="lg">Unlock</PendingButton>
      </form></CardContent>
    </Card>
  </div>;
}

function BootSkeleton() {
  return <div role="status" aria-label="Restoring console" aria-busy="true" className="grid gap-7">
    <div><Skeleton className="h-9 w-46" /><Skeleton className="mt-3 h-4 w-64 max-w-full" /></div>
    <Skeleton className="h-57" />
  </div>;
}

export function Console() {
  const [mode, setMode] = useState<Mode>();
  const [session, setSession] = useState<Session>();
  const [restoring, setRestoring] = useState(true);
  const [startupError, setStartupError] = useState<string>();
  const [page, setPage] = useState<Section>("gates");
  const activeToken = session?.token;
  const api = useMemo(() => activeToken ? createAPI(activeToken) : undefined, [activeToken]);
  const swr = useMemo(() => ({ provider: () => new Map(), revalidateOnFocus: false }), []);
  const previouslyConfigured = useRef(false);

  function navigate(target: Section) {
    window.history.replaceState(null, "", `#${target}`);
    setPage(target);
  }

  useEffect(() => {
    let mounted = true;
    function syncPage() { setPage(selectedSection()); }
    window.addEventListener("hashchange", syncPage);
    syncPage();
    fetch("/health").then((response) => response.ok ? response.json() : null).then((data: { mode?: Mode } | null) => {
      if (mounted && data?.mode) setMode(data.mode);
    }).catch(() => {});
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) setRestoring(false);
    else createAPI(token)<Account>("/account").then((account) => {
      if (!mounted) return;
      setSession({ token, account });
      setMode(account.mode);
      if (!account.configured) navigate("account");
      previouslyConfigured.current = account.configured;
    }).catch((error: unknown) => {
      if (mounted) { sessionStorage.removeItem(TOKEN_KEY); setStartupError(errorMessage(error)); }
    }).finally(() => { if (mounted) setRestoring(false); });
    return () => { mounted = false; window.removeEventListener("hashchange", syncPage); };
  }, []);

  async function unlock(token: string) {
    setStartupError(undefined);
    const account = await createAPI(token)<Account>("/account");
    sessionStorage.setItem(TOKEN_KEY, token);
    setSession({ token, account });
    setMode(account.mode);
    previouslyConfigured.current = account.configured;
    navigate(account.configured ? selectedSection() : "account");
  }

  function lock() {
    sessionStorage.removeItem(TOKEN_KEY);
    setSession(undefined);
    setStartupError(undefined);
    navigate("gates");
  }

  function syncAccount(account: Account) {
    setSession((current) => current && { ...current, account });
    if (!account.configured || !previouslyConfigured.current) navigate(account.configured ? "gates" : "account");
    previouslyConfigured.current = account.configured;
  }

  const account = session?.account;
  const visiblePage = account && !account.configured ? "account" : page;
  const section = sections[visiblePage];
  return <Shell mode={mode} page={visiblePage} unlocked={Boolean(session)} lock={lock}>
    {restoring ? <BootSkeleton /> : api && account ?
      <SWRConfig key={String(account.configured)} value={swr}>
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b pb-5 lg:mb-8 lg:pb-6">
          <div>
            <h1 className="text-2xl font-semibold">{section.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{section.description}</p>
          </div>
          {visiblePage !== "account" && <RefreshControl />}
        </header>
        {visiblePage === "gates" && <Gates api={api} mode={account.mode} />}
        {visiblePage === "cameras" && <Cameras api={api} />}
        {visiblePage === "passes" && <Passes api={api} />}
        {visiblePage === "notifications" && <Notices api={api} />}
        {visiblePage === "account" && <AccountPage api={api} account={account} onChange={syncAccount} />}
      </SWRConfig> : <Unlock submit={unlock} previousError={startupError} />}
    <Toaster theme="dark" />
  </Shell>;
}
