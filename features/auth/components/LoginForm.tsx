"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Controller, useForm, type FieldValues, type Path } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { emailSignInSchema, emailSignUpSchema, resetPasswordSchema } from "@/features/auth/schema";
import { authErrorCode, authErrorMessage } from "@/lib/auth/auth-errors";
import { firebaseAuth } from "@/lib/auth/firebase-client";

import { GoogleIcon } from "./GoogleIcon";

// Spec 01, sign-in flow steps 1–6.

class SessionError extends Error {}

async function postSession(idToken: string): Promise<Response> {
  return fetch("/api/auth/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
}

/** Steps 3–6: trade the ID token for the session cookie, then drop the client session. */
async function startSession(user: User, next: string) {
  const auth = await firebaseAuth();
  try {
    let res = await postSession(await user.getIdToken());
    if (res.status === 401) {
      // Clock skew can make a fresh token look invalid; retry once with a refreshed token.
      res = await postSession(await user.getIdToken(true));
    }
    if (!res.ok) throw new SessionError("Couldn't start your session. Try signing in again.");
  } finally {
    await signOut(auth);
  }
  // Full navigation so middleware and Server Components see the new cookie.
  window.location.assign(next);
}

function errorText(error: unknown): string {
  return error instanceof SessionError ? error.message : authErrorMessage(error);
}

export function LoginForm({ next }: { next: string }) {
  const [busy, setBusy] = useState<"google" | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");

  const run = useCallback(async (kind: "google" | "email", fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
      setBusy(null);
    }
  }, []);

  // Coming back from the signInWithRedirect fallback.
  useEffect(() => {
    let active = true;
    (async () => {
      const auth = await firebaseAuth();
      const result = await getRedirectResult(auth).catch((e: unknown) => {
        if (active) setError(authErrorMessage(e));
        return null;
      });
      if (active && result?.user) await run("google", () => startSession(result.user, next));
    })();
    return () => {
      active = false;
    };
  }, [next, run]);

  const google = () =>
    run("google", async () => {
      const auth = await firebaseAuth();
      const provider = new GoogleAuthProvider();
      // Always show Google's account chooser. Signing out of HisabNikash doesn't sign the
      // browser out of Google, so without this Google silently reuses the last account.
      provider.setCustomParameters({ prompt: "select_account" });
      try {
        const { user } = await signInWithPopup(auth, provider);
        await startSession(user, next);
      } catch (e) {
        if (authErrorCode(e) === "auth/popup-blocked") {
          await signInWithRedirect(auth, provider); // navigates away
          return;
        }
        throw e;
      }
    });

  return (
    <Card className="w-full max-w-sm">
      <CardHeader className="items-center text-center">
        <div
          aria-hidden="true"
          className="bg-hero mx-auto mb-2 flex size-12 items-center justify-center rounded-xl text-2xl font-bold text-white"
        >
          ৳
        </div>
        <CardTitle>
          <h1 className="text-xl font-semibold">Welcome to HisabNikash</h1>
        </CardTitle>
        <CardDescription>Track your spending in Taka, privately.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          disabled={busy !== null}
          onClick={google}
        >
          {busy === "google" ? <Loader2 className="animate-spin" aria-hidden /> : <GoogleIcon />}
          Continue with Google
        </Button>

        <FieldSeparator>or use email</FieldSeparator>

        {mode === "reset" ? (
          <ResetForm onBack={() => setMode("signin")} />
        ) : (
          <Tabs value={mode} onValueChange={(v) => setMode(v as "signin" | "signup")}>
            <TabsList className="w-full">
              <TabsTrigger value="signin">Sign in</TabsTrigger>
              <TabsTrigger value="signup">Create account</TabsTrigger>
            </TabsList>
            <TabsContent value="signin">
              <EmailForm
                schema={emailSignInSchema}
                submitLabel="Sign in"
                passwordAutoComplete="current-password"
                busy={busy}
                onSubmit={(v) =>
                  run("email", async () => {
                    const auth = await firebaseAuth();
                    const { user } = await signInWithEmailAndPassword(auth, v.email, v.password);
                    await startSession(user, next);
                  })
                }
              />
              <Button
                type="button"
                variant="link"
                className="mt-2 h-auto px-0"
                onClick={() => setMode("reset")}
              >
                Forgot password?
              </Button>
            </TabsContent>
            <TabsContent value="signup">
              <EmailForm
                schema={emailSignUpSchema}
                submitLabel="Create account"
                passwordAutoComplete="new-password"
                busy={busy}
                onSubmit={(v) =>
                  run("email", async () => {
                    const auth = await firebaseAuth();
                    const { user } = await createUserWithEmailAndPassword(
                      auth,
                      v.email,
                      v.password,
                    );
                    await startSession(user, next);
                  })
                }
              />
            </TabsContent>
          </Tabs>
        )}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

type Credentials = { email: string; password: string };

function EmailForm<S extends z.ZodType<Credentials>>({
  schema,
  submitLabel,
  passwordAutoComplete,
  busy,
  onSubmit,
}: {
  schema: S;
  submitLabel: string;
  passwordAutoComplete: "current-password" | "new-password";
  busy: "google" | "email" | null;
  onSubmit: (values: Credentials) => Promise<void>;
}) {
  const form = useForm<Credentials>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <FieldGroup className="pt-2">
        <TextField form={form} name="email" label="Email" type="email" autoComplete="email" />
        <TextField
          form={form}
          name="password"
          label="Password"
          type="password"
          autoComplete={passwordAutoComplete}
        />
        <Button type="submit" className="w-full" disabled={busy !== null}>
          {busy === "email" ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {submitLabel}
        </Button>
      </FieldGroup>
    </form>
  );
}

function ResetForm({ onBack }: { onBack: () => void }) {
  const [sending, setSending] = useState(false);
  const form = useForm<{ email: string }>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { email: "" },
  });

  const submit = form.handleSubmit(async ({ email }) => {
    setSending(true);
    try {
      await sendPasswordResetEmail(await firebaseAuth(), email);
    } catch (e) {
      // Don't reveal whether an account exists; only surface rate limits and network errors.
      const code = authErrorCode(e);
      if (code === "auth/too-many-requests" || code === "auth/network-request-failed") {
        toast.error(authErrorMessage(e));
        setSending(false);
        return;
      }
    }
    toast.success("If an account exists for that email, a reset link is on its way.");
    setSending(false);
    onBack();
  });

  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup>
        <TextField form={form} name="email" label="Email" type="email" autoComplete="email" />
        <Button type="submit" className="w-full" disabled={sending}>
          {sending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Send reset link
        </Button>
        <Button type="button" variant="ghost" onClick={onBack}>
          Back to sign in
        </Button>
      </FieldGroup>
    </form>
  );
}

function TextField<T extends FieldValues>({
  form,
  name,
  label,
  type,
  autoComplete,
}: {
  form: ReturnType<typeof useForm<T>>;
  name: Path<T>;
  label: string;
  type: "email" | "password";
  autoComplete: string;
}) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={`login-${name}`}>{label}</FieldLabel>
          <Input
            {...field}
            id={`login-${name}`}
            type={type}
            autoComplete={autoComplete}
            aria-invalid={fieldState.invalid}
          />
          {fieldState.invalid ? <FieldError errors={[fieldState.error]} /> : null}
        </Field>
      )}
    />
  );
}
