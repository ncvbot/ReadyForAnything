import { callBackend } from "@/lib/backend";
import { Lang, OverviewResponse } from "@/lib/contract";
import { mockOverview } from "@/lib/mock-backend";

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("lang") ?? "en";
  const lang = Lang.safeParse(raw).success ? (raw as Lang) : "en";
  return callBackend({
    path: "/overview",
    method: "GET",
    query: { lang },
    schema: OverviewResponse,
    mock: () => mockOverview(lang),
  });
}
