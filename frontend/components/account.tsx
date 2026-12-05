"use client";

import { Building2, KeyRound, LogOut, Radio, Shield } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ConfirmAction, EmptyState, ErrorPanel, Field, LoadingRows, PendingButton, useOperation } from "@/components/common";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { errorMessage, useEndpoint, type Account, type API, type Property } from "@/lib/api";

function Properties({ api }: { api: API }) {
  const properties = useEndpoint<{ properties: Property[] }>(api, "/properties");
  return <section className="xl:col-span-2" aria-labelledby="properties-title">
    <h2 id="properties-title" className="mb-3 text-xl font-semibold">Properties</h2>
    {!properties.data ? (properties.error ? <ErrorPanel error={properties.error} retry={() => void properties.mutate()} /> : <LoadingRows label="Loading properties" count={2} />) :
      properties.data.properties.length ? <Card className="py-0"><ul className="divide-y px-6">
        {properties.data.properties.map((property) => <li key={property.id} className="flex items-center justify-between gap-3 py-4">
          <div className="flex items-center gap-3"><Building2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /><p className="font-semibold wrap-anywhere">{property.name}</p></div>
          {property.balance != null && <span className="text-right text-sm text-muted-foreground">Balance: {property.balance}</span>}
        </li>)}
      </ul></Card> : <EmptyState icon={Building2} title="No properties found" />}
  </section>;
}

export function AccountPage({ api, account, onChange }: { api: API; account: Account; onChange: (account: Account) => void }) {
  const [phone, setPhone] = useState("");
  const [sms, setSMS] = useState<{ message: string; error: boolean }>();
  const [loginError, setLoginError] = useState<string>();
  const send = useOperation();
  const login = useOperation();
  const check = useOperation();
  const push = useOperation();

  function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSMS(undefined);
    void send.run(async () => {
      const result = await api<{ message?: string }>("/account/code", "POST", { phone });
      setSMS({ message: result.message || "Enter the SMS code from Intelpark.", error: false });
      document.getElementById("intelpark-sms")?.focus();
    }, (error) => setSMS({ message: errorMessage(error), error: true }));
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!(document.getElementById("intelpark-phone") as HTMLInputElement).reportValidity()) return;
    const form = event.currentTarget;
    const code = new FormData(form).get("code");
    setLoginError(undefined);
    void login.run(async () => {
      await api("/account/login", "POST", { phone, code });
      form.reset();
      setPhone("");
      setSMS(undefined);
      onChange({ ...account, configured: true });
      toast.success("Intelpark login saved.");
    }, (error) => setLoginError(errorMessage(error)));
  }

  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const token = new FormData(form).get("token");
    void push.run(async () => {
      await api("/push-token", "PUT", { token });
      form.reset();
      toast.success(account.mode === "demo" ? "Demo push registration accepted." : "Intelpark accepted the Firebase token.");
    });
  }

  return <div className="grid items-start gap-5 xl:grid-cols-2">
    {account.configured && <Properties api={api} />}
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><KeyRound aria-hidden="true" className="size-4" />Intelpark login</CardTitle>
        <CardDescription>{account.mode === "demo" ? "Demo login is available. SMS and account changes are simulated." : account.configured ? "Your Intelpark login is saved." : "Sign in with the phone number registered with Intelpark."}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {account.configured && <div className="flex flex-wrap gap-2 border-b pb-4">
          <PendingButton pending={check.pending} variant="outline" size="sm" onClick={() => check.run(async () => {
            const status = await api<{ authenticated: boolean }>("/account/check");
            if (status.authenticated) toast.success("Intelpark accepted the saved login.");
            else toast.error("Intelpark needs a new SMS login.");
          })}>{!check.pending && <Shield />}Check login</PendingButton>
          <ConfirmAction trigger={<Button variant="ghost" size="sm"><LogOut />Sign out</Button>} title="Sign out of Intelpark?" description="This clears the saved Intelpark login on this gateway." confirm="Sign out" danger perform={async () => {
            const result = await api<Account>("/account", "DELETE");
            onChange(result);
            toast.success("Intelpark login cleared from the gateway.");
          }} />
        </div>}
        <form className="grid gap-3" onSubmit={requestCode}>
          <Field id="intelpark-phone" label="Registered phone number"><Input id="intelpark-phone" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+7 (999) 123-45-67" autoComplete="tel" maxLength={48} required /></Field>
          <PendingButton pending={send.pending} type="submit" variant="outline" className="justify-self-start">Request SMS code</PendingButton>
        </form>
        {sms && <Alert variant={sms.error ? "destructive" : "default"} role={sms.error ? "alert" : "status"}><AlertDescription>{sms.message}</AlertDescription></Alert>}
        <form className="grid gap-3" onSubmit={signIn}>
          <Field id="intelpark-sms" label="SMS code"><Input id="intelpark-sms" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]+" maxLength={12} /></Field>
          {loginError && <Alert variant="destructive"><AlertDescription>{loginError}</AlertDescription></Alert>}
          <PendingButton pending={login.pending} type="submit" className="justify-self-start">Sign in</PendingButton>
        </form>
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Radio aria-hidden="true" className="size-4" />Push registration</CardTitle>
        <CardDescription>Register a Firebase device token issued for use with Intelpark.</CardDescription></CardHeader>
      <CardContent><form onSubmit={register} className="grid gap-3">
        <Field id="firebase-token" label="Firebase token"><Input id="firebase-token" name="token" type="password" required autoComplete="off" maxLength={4096} disabled={!account.configured} /></Field>
        <PendingButton pending={push.pending} type="submit" variant="outline" className="justify-self-start" disabled={!account.configured}>Register token</PendingButton>
      </form></CardContent>
    </Card>
  </div>;
}
