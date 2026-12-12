import { callBackend } from "@/lib/backend";
import { CheckRequest, CheckResponse } from "@/lib/contract";
import { mockCheck } from "@/lib/mock-backend";

export async function POST(request: Request) {
  const body = CheckRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    const empty = body.error.issues.some((i) => i.path[0] === "location");
    return Response.json(
      { error: empty ? "empty_query" : "bad_request", message: "Enter a place to check.", details: body.error.issues },
      { status: 422 },
    );
  }
  return callBackend({
    path: "/check",
    method: "POST",
    body: body.data,
    schema: CheckResponse,
    mock: () => mockCheck(body.data),
  });
}
