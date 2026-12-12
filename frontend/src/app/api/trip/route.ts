import { callBackend } from "@/lib/backend";
import { TripRequest, TripResponse } from "@/lib/contract";
import { mockTrip } from "@/lib/mock-backend";

export async function POST(request: Request) {
  const body = TripRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    const empty = body.error.issues.some((i) => i.path[0] === "from" || i.path[0] === "to");
    return Response.json(
      { error: empty ? "empty_query" : "bad_request", message: "Enter a starting point and a destination.", details: body.error.issues },
      { status: 422 },
    );
  }
  return callBackend({
    path: "/trip",
    method: "POST",
    body: body.data,
    schema: TripResponse,
    mock: () => mockTrip(body.data),
  });
}
