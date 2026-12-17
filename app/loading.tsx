import { AppLoader } from "@/components/shell/AppLoader";

// First load: shown while the app shell checks the session and the first page fetches its data.
export default function Loading() {
  return <AppLoader />;
}
