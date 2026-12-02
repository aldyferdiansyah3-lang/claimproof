import { NextResponse } from "next/server";

export function GET() {
  return NextResponse.json({
    status: "ok",
    project: "claimproof",
    version: "0.1.0-day2",
    time: new Date().toISOString(),
  });
}
