"use client";

import { use } from "react";
import UnifiedCaptureForm from "@/components/UnifiedCaptureForm";

export default function SubmissionViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <UnifiedCaptureForm submissionId={id} />;
}
