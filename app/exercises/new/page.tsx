"use client";

import { addDoc, collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import ExerciseFormPage from "../components/ExerciseFormPage";
import { createPayload, emptyExerciseValues } from "../lib/exerciseForm";

export default function NewExercisePage() {
  return (
    <ExerciseFormPage
      title="New exercise"
      description="Add an exercise to your library to use it in workouts and programs."
      breadcrumbLabel="New exercise"
      initialValues={emptyExerciseValues}
      submitLabel="Save exercise"
      savedMessage="Exercise added."
      mode="create"
      onSubmit={async (values) => {
        const ref = await addDoc(collection(db, "exercises"), createPayload(values));
        return `/exercises/${ref.id}`;
      }}
    />
  );
}
