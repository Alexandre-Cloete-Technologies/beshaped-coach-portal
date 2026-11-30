"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import ProgramBuilder from "../components/ProgramBuilder";
import {
  toFirestorePayload,
  type ProgramFormData,
} from "../lib/useProgramEditor";

import { useToast } from "@/lib/toast";

/** The new-program draft lives in this browser, one per coach, so coaches sharing a computer don't see each other's. */
const draftKeyFor = (uid: string) => `program-builder-draft:${uid}`;
/** Older builds kept a single shared draft under this key. */
const LEGACY_DRAFT_KEY = "program-builder-draft";

export default function ProgramBuilderPage() {
  const toast = useToast();
  const router = useRouter();
  const { uid } = useSignedInCoach();
  const draftKey = draftKeyFor(uid);
  const [saving, setSaving] = useState(false);

  // Drop the old shared draft: it can't be told apart from another coach's.
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_DRAFT_KEY);
    } catch {
      // storage unavailable
    }
  }, []);

  const handleSave = async (data: ProgramFormData) => {
    setSaving(true);
    try {
      await addDoc(collection(db, "programs"), {
        ...toFirestorePayload(data),
        daysPerWeek: 7,
        difficulty: "intermediate",
        coverImage: "",
        createdBy: "coach",
        createdAt: serverTimestamp(),
        isActive: true,
        assignedTo: [],
      });
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // storage unavailable
      }
      toast.success(`"${data.name.trim()}" created.`);
      router.push("/programs");
    } catch (error) {
      console.error("Error saving program:", error);
      toast.error("Failed to save program. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProgramBuilder
      key={draftKey}
      draftKey={draftKey}
      showClearButton
      saving={saving}
      submitLabel="Save"
      backHref="/programs"
      onSave={handleSave}
    />
  );
}
