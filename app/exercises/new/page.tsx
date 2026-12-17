"use client";

import { addDoc, collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useMessages } from "@/lib/i18n/LocaleProvider";
import ExerciseFormPage from "../components/ExerciseFormPage";
import { createPayload, emptyExerciseValues } from "../lib/exerciseForm";

export default function NewExercisePage() {
  const copy = useMessages().exerciseForm;
  return (
    <ExerciseFormPage
      title={copy.newTitle}
      description={copy.newDescription}
      breadcrumbLabel={copy.newTitle}
      initialValues={emptyExerciseValues}
      submitLabel={copy.save}
      savedMessage={copy.added}
      mode="create"
      onSubmit={async (values) => {
        const ref = await addDoc(collection(db, "exercises"), createPayload(values));
        return `/exercises/${ref.id}`;
      }}
    />
  );
}
