// Next.js runs `register()` once when the server starts. Spec 11: refuse a bad AI setting
// (BR-11.2) with a clear error, and in development check that Ollama has the models (FR-11.8).

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startAi } = await import("@/lib/ai");
  try {
    await startAi();
  } catch (error) {
    console.error(`\nAI configuration error: ${error instanceof Error ? error.message : error}\n`);
    throw error;
  }
}
