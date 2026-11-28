import { redirect } from "next/navigation";

// Middleware sends signed-out visitors from /dashboard on to /login.
export default function Home() {
  redirect("/dashboard");
}
