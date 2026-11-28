import { NotFoundContent } from "@/components/shell/NotFoundContent";

// Rendered inside the shell when a page calls notFound() (BR-1.3: other users' records 404).
export default function AppNotFound() {
  return <NotFoundContent />;
}
