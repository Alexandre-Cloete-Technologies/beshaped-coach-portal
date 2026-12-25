"use client";

import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import ConfirmModal from "../components/ConfirmModal";
import FormSection from "../components/FormSection";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { db } from "@/lib/firebase";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients } from "@/lib/coachScope";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import ClientPicker, { type PickerClient } from "./components/ClientPicker";
import MeasureField from "./components/MeasureField";
import PhotoSlots, { emptyPosePhotos, type PosePhotos } from "./components/PhotoSlots";
import AssessmentSummary, { type SectionProgress } from "./components/AssessmentSummary";
import AssessmentDateField from "./components/AssessmentDateField";
import {
  CIRCUMFERENCE_KEYS,
  LIMB_ROWS,
  SKINFOLD_SITES,
  TORSO_FIELDS,
  countFilled,
  type CircumferenceKey,
  type Sex,
} from "./lib/fields";
import { computeBmi, jacksonPollock7BodyFat, skinfoldSum } from "./lib/bodyComposition";
import { formatDate, localDateString, parseLocalDate } from "./lib/dates";
import {
  NO_CLIENT,
  emptyDraft,
  isEmptyDraft,
  readDraftStore,
  writeDraftStore,
  type ClientDraft,
  type DraftStore,
} from "./lib/drafts";

const localToday = () => localDateString(new Date());

/** When the client's newest assessment was made, or null if they have none. */
async function loadLastAssessmentDate(userId: string): Promise<Date | null> {
  const snapshot = await getDocs(query(collection(db, "assessments"), where("userId", "==", userId)));
  if (snapshot.empty) return null;
  const newest = snapshot.docs.sort((a, b) => {
    const aTime = a.data().createdAt?.toMillis?.() ?? 0;
    const bTime = b.data().createdAt?.toMillis?.() ?? 0;
    return bTime - aTime;
  })[0];
  const createdAt = newest.data().createdAt;
  if (createdAt?.toDate) return createdAt.toDate();
  if (createdAt) return new Date(createdAt);
  return null;
}

export default function AssessmentPage() {
  const { uid, role } = useSignedInCoach();
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.assessment;
  const [loadedClients, setClients] = useState<PickerClient[]>([]);
  // Stand-ins for a missing name or email, in the portal's language.
  const clients = useMemo(
    () => loadedClients.map((c) => ({ ...c, name: t.placeholders[c.name] ?? c.name, email: t.placeholders[c.email] ?? c.email })),
    [loadedClients, t]
  );
  const [loadingClients, setLoadingClients] = useState(true);
  // Last assessment date, tagged with the client it was looked up for; another client means still loading.
  const [lastAssessment, setLastAssessment] = useState<{ clientId: string; date: Date | null } | null>(null);

  // Every client's draft (read once; protected pages only render in the browser, after sign-in).
  const [store, setStore] = useState<DraftStore>(() => readDraftStore(uid, localToday()));
  // Photos per client for this visit only: File objects can't be stored in the browser's storage.
  const [photosByClient, setPhotosByClient] = useState<Record<string, PosePhotos>>({});
  const [confirmClear, setConfirmClear] = useState(false);

  const selectedClientId = store.selectedClientId;
  const draftKey = selectedClientId || NO_CLIENT;
  const form: ClientDraft = store.drafts[draftKey] ?? emptyDraft(localToday());
  const photos = photosByClient[draftKey] ?? emptyPosePhotos();

  useEffect(() => writeDraftStore(uid, store), [uid, store]);

  /** Changes the selected client's draft. */
  const updateForm = (patch: Partial<ClientDraft>) =>
    setStore((s) => {
      const key = s.selectedClientId || NO_CLIENT;
      const current = s.drafts[key] ?? emptyDraft(localToday());
      return { ...s, drafts: { ...s.drafts, [key]: { ...current, ...patch } } };
    });

  /**
   * Shows another client's draft. Numbers typed before any client was chosen go with the first client picked
   * (if that client has no draft yet), since that's the usual order: measure, then pick who it was.
   */
  const selectClient = (clientId: string) => {
    const unassigned = store.drafts[NO_CLIENT];
    const carryOver =
      !store.selectedClientId && unassigned !== undefined && !isEmptyDraft(unassigned) && !store.drafts[clientId];
    if (!carryOver) {
      setStore((s) => ({ ...s, selectedClientId: clientId }));
      return;
    }
    setStore((s) => {
      const rest = Object.fromEntries(Object.entries(s.drafts).filter(([k]) => k !== NO_CLIENT));
      return { ...s, selectedClientId: clientId, drafts: { ...rest, [clientId]: unassigned } };
    });
    setPhotosByClient((p) => {
      const { [NO_CLIENT]: moved, ...others } = p;
      return moved ? { ...others, [clientId]: moved } : p;
    });
  };

  // Loads this coach's clients (all for an admin).
  useEffect(() => {
    let cancelled = false;
    const fetchClients = async () => {
      try {
        const clientDocs = await fetchScopedClients({ uid, role });
        const fetched: PickerClient[] = clientDocs.map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            name: data.displayName || data.username || "Unknown User",
            email: data.email || "No email",
          };
        });
        if (!cancelled) setClients(fetched);
      } catch (err) {
        console.error("Error fetching clients:", err);
      } finally {
        if (!cancelled) setLoadingClients(false);
      }
    };
    void fetchClients();
    return () => {
      cancelled = true;
    };
  }, [uid, role]);

  // A draft may name a client from before scoping; only look up clients in this coach's set.
  const selectedInScope = clients.some((c) => c.id === selectedClientId);
  const lookUpLastAssessment = Boolean(selectedClientId && selectedInScope);
  const loadingLastAssessment = lookUpLastAssessment && lastAssessment?.clientId !== selectedClientId;
  const lastAssessmentDate =
    lookUpLastAssessment && lastAssessment?.clientId === selectedClientId ? lastAssessment.date : null;

  useEffect(() => {
    if (!selectedClientId || !selectedInScope) return;
    let cancelled = false;
    const clientId = selectedClientId;
    loadLastAssessmentDate(clientId)
      .then((date) => {
        if (!cancelled) setLastAssessment({ clientId, date });
      })
      .catch((err) => {
        console.error("Error fetching last assessment:", err);
        if (!cancelled) setLastAssessment({ clientId, date: null });
      });
    return () => {
      cancelled = true;
    };
  }, [selectedClientId, selectedInScope]);

  /** Clients (in this coach's list) who have measurements typed but not saved. */
  const draftClientIds = useMemo(
    () => new Set(Object.entries(store.drafts).filter(([id, d]) => id !== NO_CLIENT && !isEmptyDraft(d)).map(([id]) => id)),
    [store.drafts]
  );

  // === Results and progress ===

  const skinfoldValues = SKINFOLD_SITES.map((s) => form.skinfolds[s]);
  const bmi = useMemo(() => computeBmi(form.height, form.weight), [form.height, form.weight]);
  const skinfoldTotal = skinfoldSum(skinfoldValues);
  const bodyFat = jacksonPollock7BodyFat(form.sex, form.age, skinfoldValues);

  const missingForBodyFat = [
    !form.sex && copy.sexWord,
    !form.age.trim() && copy.ageWord,
    skinfoldTotal.count < 7 && copy.skinfoldsLeft(7 - skinfoldTotal.count),
  ].filter(Boolean) as string[];
  const bodyFatHint = bodyFat === null ? copy.needs(missingForBodyFat.join(", ") || copy.validValues) : null;

  const basicsFilled = countFilled([form.sex, form.age, form.height, form.weight]);
  const circumferencesFilled = countFilled(Object.values(form.circumferences));
  const skinfoldsFilled = countFilled(skinfoldValues);
  const photosFilled = Object.values(photos).filter(Boolean).length;

  const sections: SectionProgress[] = [
    { id: "basics", label: copy.basics, filled: basicsFilled, total: 4 },
    { id: "circumferences", label: copy.circumferences, filled: circumferencesFilled, total: CIRCUMFERENCE_KEYS.length },
    { id: "skinfolds", label: copy.skinfolds, filled: skinfoldsFilled, total: SKINFOLD_SITES.length },
    { id: "photos", label: copy.photosShort, filled: photosFilled, total: 3 },
  ];
  const formIsEmpty = isEmptyDraft(form) && photosFilled === 0;

  const setCircumference = (key: CircumferenceKey) => (value: string) =>
    updateForm({ circumferences: { ...form.circumferences, [key]: value } });
  const setSkinfold = (site: string) => (value: string) => updateForm({ skinfolds: { ...form.skinfolds, [site]: value } });

  /** Clears the selected client's draft and photos; other clients' drafts stay. */
  const clearForm = () => {
    setStore((s) => {
      const key = s.selectedClientId || NO_CLIENT;
      const rest = Object.fromEntries(Object.entries(s.drafts).filter(([k]) => k !== key));
      return { ...s, drafts: rest };
    });
    setPhotosByClient((p) => {
      const rest = { ...p };
      delete rest[draftKey];
      return rest;
    });
  };

  const selectedName = clients.find((c) => c.id === selectedClientId)?.name ?? null;

  return (
    <div className="min-h-dvh bg-background">
      <Sidebar />

      <main className="lg:ml-[220px] min-h-dvh">
        <div className="w-full p-8">
          <PageHeader
            title={copy.title}
            description={copy.description}
            actions={
              <Button variant="outline" onClick={() => setConfirmClear(true)} disabled={formIsEmpty}>
                <RotateCcw />
                {copy.clearForm}
              </Button>
            }
          />

          {/* Who and when */}
          <div className="mb-6 grid gap-4 rounded-xl border border-border bg-card p-5 shadow-sm md:grid-cols-[minmax(0,1fr)_14rem] lg:grid-cols-[minmax(0,1fr)_14rem_auto] lg:items-end xl:grid-cols-[minmax(0,28rem)_14rem_minmax(0,1fr)]">
            <ClientPicker
              clients={clients}
              loading={loadingClients}
              selectedId={selectedInScope ? selectedClientId : ""}
              draftIds={draftClientIds}
              onSelect={selectClient}
            />
            <AssessmentDateField value={form.assessmentDate} onChange={(assessmentDate) => updateForm({ assessmentDate })} />
            <div className="md:col-span-2 lg:col-span-1 lg:pb-2.5 lg:text-right">
              <p className="text-xs font-medium text-muted-foreground">{copy.lastAssessment}</p>
              <p className="mt-0.5 text-sm text-card-foreground">
                {!lookUpLastAssessment ? (
                  <span className="text-muted-foreground">—</span>
                ) : loadingLastAssessment ? (
                  <span className="text-muted-foreground">{copy.loading}</span>
                ) : lastAssessmentDate ? (
                  formatDate(lastAssessmentDate, locale)
                ) : (
                  <span className="text-muted-foreground">{copy.noneYet}</span>
                )}
              </p>
            </div>
          </div>

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="space-y-6">
              <FormSection progressLabel={copy.progress} id="basics" title={copy.basics} description={copy.basicsHint} filled={basicsFilled} total={4}>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <SexToggle value={form.sex} onChange={(sex) => updateForm({ sex })} />
                  <MeasureField label={copy.age} unit={copy.yearsUnit} value={form.age} onChange={(age) => updateForm({ age })} placeholder="32" />
                  <MeasureField label={copy.height} unit="cm" value={form.height} onChange={(height) => updateForm({ height })} placeholder="175" />
                  <MeasureField label={copy.weight} unit="kg" value={form.weight} onChange={(weight) => updateForm({ weight })} placeholder="72.5" />
                </div>
              </FormSection>

              <FormSection progressLabel={copy.progress}
                id="circumferences"
                title={copy.circumferences}
                description={copy.circumferencesHint}
                filled={circumferencesFilled}
                total={CIRCUMFERENCE_KEYS.length}
              >
                <SubHeading>{copy.torso}</SubHeading>
                <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
                  {TORSO_FIELDS.map(({ key, label }) => (
                    <MeasureField
                      key={key}
                      label={copy.torsoFields[key] ?? label}
                      unit="cm"
                      value={form.circumferences[key]}
                      onChange={setCircumference(key)}
                    />
                  ))}
                </div>

                <SubHeading className="mt-6">{copy.limbs}</SubHeading>
                <div
                  role="table"
                  aria-label={copy.limbTable}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)_minmax(0,9rem)] items-center gap-x-4 gap-y-2.5 sm:grid-cols-[minmax(0,12rem)_minmax(0,10rem)_minmax(0,10rem)]"
                >
                  <div role="row" className="contents">
                    {/* Keeps its grid cell; only the text is hidden. */}
                    <span role="columnheader">
                      <span className="sr-only">{copy.measurement}</span>
                    </span>
                    <span role="columnheader" className="text-xs font-medium text-muted-foreground">
                      {copy.left}
                    </span>
                    <span role="columnheader" className="text-xs font-medium text-muted-foreground">
                      {copy.right}
                    </span>
                  </div>
                  {LIMB_ROWS.map((row) => {
                    const label = copy.limbRows[row.id] ?? row.label;
                    return (
                      <div role="row" key={row.id} className="contents">
                        <span role="rowheader" className="text-sm text-card-foreground">
                          {label}
                        </span>
                        <div role="cell">
                          <MeasureField
                            hideLabel
                            label={copy.sided(label, copy.left)}
                            unit="cm"
                            value={form.circumferences[row.left]}
                            onChange={setCircumference(row.left)}
                          />
                        </div>
                        <div role="cell">
                          <MeasureField
                            hideLabel
                            label={copy.sided(label, copy.right)}
                            unit="cm"
                            value={form.circumferences[row.right]}
                            onChange={setCircumference(row.right)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </FormSection>

              <FormSection progressLabel={copy.progress}
                id="skinfolds"
                title={copy.skinfolds}
                description={copy.skinfoldsHint}
                filled={skinfoldsFilled}
                total={SKINFOLD_SITES.length}
              >
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {SKINFOLD_SITES.map((site) => (
                    <MeasureField
                      key={site}
                      label={copy.skinfoldSites[site] ?? site}
                      unit="mm"
                      value={form.skinfolds[site]}
                      onChange={setSkinfold(site)}
                    />
                  ))}
                </div>
              </FormSection>

              <FormSection progressLabel={copy.progress} id="photos" title={copy.photos} description={copy.photosHint} filled={photosFilled} total={3}>
                <PhotoSlots
                  photos={photos}
                  onChange={(pose, file) =>
                    setPhotosByClient((p) => ({ ...p, [draftKey]: { ...(p[draftKey] ?? emptyPosePhotos()), [pose]: file } }))
                  }
                />
              </FormSection>
            </div>

            <div className="order-first xl:sticky xl:top-8 xl:order-none">
              <AssessmentSummary
                clientName={selectedName}
                assessedOn={parseLocalDate(form.assessmentDate)}
                bmi={bmi}
                bodyFat={bodyFat}
                skinfoldTotal={skinfoldTotal}
                bodyFatHint={bodyFatHint}
                sections={sections}
              />
            </div>
          </div>
        </div>
      </main>

      <ConfirmModal
        isOpen={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={clearForm}
        title={copy.clearTitle}
        message={selectedName ? copy.clearMessageFor(selectedName) : copy.clearMessage}
        confirmLabel={copy.clearForm}
        confirmLoadingLabel={copy.clearing}
        cancelLabel={copy.cancel}
      />
    </div>
  );
}

function SubHeading({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h3 className={cn("mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground", className)}>
      {children}
    </h3>
  );
}

/** Female / male as a two-option segmented control. */
function SexToggle({ value, onChange }: { value: Sex | ""; onChange: (v: Sex) => void }) {
  const copy = useMessages().assessment;
  const options: { value: Sex; label: string }[] = [
    { value: "female", label: copy.female },
    { value: "male", label: copy.male },
  ];
  return (
    <div className="min-w-0">
      <p id="sex-label" className="mb-1.5 block text-xs font-medium text-muted-foreground">
        {copy.sex}
      </p>
      <div role="radiogroup" aria-labelledby="sex-label" className="flex h-10 gap-1 rounded-lg border border-border bg-muted/50 p-1">
        {options.map((o) => {
          const checked = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => onChange(o.value)}
              className={cn(
                "flex-1 rounded-md text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                checked ? "bg-card font-medium text-card-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
