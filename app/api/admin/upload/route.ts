import { NextRequest, NextResponse } from "next/server";
import { uploadFile } from "@/shared/storage";
import { adminGuard } from "@/shared/admin-auth";

export const POST = adminGuard(async (request: NextRequest) => {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ success: false, error: { message: "No file" } }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Upload to cloud storage
    const url = await uploadFile(buffer, file.name, "uploads", file.type);

    return NextResponse.json({
      success: true,
      data: { url, fileName: file.name },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed";
    console.error("Upload error:", message);
    return NextResponse.json({ success: false, error: { message } }, { status: 500 });
  }
});
