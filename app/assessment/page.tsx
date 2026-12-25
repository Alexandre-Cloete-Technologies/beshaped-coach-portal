"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Pencil, RotateCcw, Save } from "lucide-react";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import ConfirmModal from "../components/ConfirmModal";
import FormSection from "../components/FormSection";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { useSignedInCoach } from "@/lib/auth/AuthProvider";
import { fetchScopedClients } from "@/lib/coachScope";
import { useLocale, useMessages } from "@/lib/i18n/LocaleProvider";
import ClientPicker, { type PickerClient } from "./components/ClientPicker";
import MeasureField from "./components/MeasureField";
import PhotoSlots, { emptyPosePhotos, type PosePhotos } from "./components/PhotoSlots";
import AssessmentSummary, { type SectionProgress } from "./components/AssessmentSummary";
import AssessmentDateField from "./components/AssessmentDateField";
import AssessmentHistory from "./components/AssessmentHistory";
import {
  CIRCUMFERENCE_KEYS,
  LIMB_ROWS,
  PHOTO_POSES,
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
import {
  AssessmentConflict,
  MAX_OBSERVATIONS,
  circumferenceField,
  deleteAssessment,
  listAssessments,
  saveAssessment,
  skinfoldField,
  toDraft,
  toMeasurements,
  type AssessmentRecord,
} from "./lib/store";

const localToday = () => localDateString(new Date());

type View = "form" | "history";

export default function AssessmentPage() {
  const { uid, role } = useSignedInCoach();
  const { locale } = useLocale();
  const t = useMessages();
  const copy = t.assessment;
  const toast = useToast();
  const [loadedClients, setClients] = useState<PickerClient[]>([]);
  // Stand-ins for a missing name or email, in the portal's language.
  const clients = useMemo(
    () => loadedClients.map((c) => ({ ...c, name: t.placeholders[c.name] ?? c.name, email: t.placeholders[c.email] ?? c.email })),
    [loadedClients, t]
  );
  const [loadingClients, setLoadingClients] = useState(true);
  // Saved assessments, tagged with the client they were loaded for; another client means still loading.
  // `records` is null when loading failed.
  const [history, setHistory] = useState<{ clientId: string; records: AssessmentRecord[] | null } | null>(null);
  // ?client= (the link on a client's page) opens the page for that client, with &tab=history on their history.
  const link = useSearchParams();
  const linkedClientId = link.get("client");
  const [view, setView] = useState<View>(linkedClientId && link.get("tab") === "history" ? "history" : "form");

  // Every client's draft (read once; protected pages only render in the browser, after sign-in).
  const [store, setStore] = useState<DraftStore>(() => {
    const saved = readDraftStore(uid, localToday());
    return linkedClientId ? { ...saved, selectedClientId: linkedClientId } : saved;
  });
  // Photos per client for this visit only: File objects can't be stored in the browser's storage.
  const [photosByClient, setPhotosByClient] = useState<Record<string, PosePhotos>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [toDelete, setToDelete] = useState<AssessmentRecord | null>(null);
  // A saved assessment to open for correcting, waiting for the coach's OK to drop the draft in its place.
  const [toEdit, setToEdit] = useState<AssessmentRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const saveStarted = useRef(false); // a second click can come before the button is disabled
  // Out-of-range values are only marked once the coach tries to save.
  const [showProblems, setShowProblems] = useState(false);

  const selectedClientId = store.selectedClientId;
  const draftKey = selectedClientId || NO_CLIENT;
  const form: ClientDraft = store.drafts[draftKey] ?? emptyDraft(localToday());
  const photos = photosByClient[draftKey] ?? emptyPosePhotos();

  useEffect(() => writeDraftStore(uid, store), [uid, store]);

  // Used once: a refresh after picking someone else shouldn't jump back to the linked client.
  useEffect(() => {
    if (linkedClientId) window.history.replaceState(null, "", window.location.pathname);
  }, [linkedClientId]);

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
    setShowProblems(false);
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
  const hasClient = Boolean(selectedClientId && selectedInScope);
  const loadedHistory = hasClient && history?.clientId === selectedClientId ? history : null;
  const records = loadedHistory?.records ?? null;
  const lastAssessmentDate = records?.length ? parseLocalDate(records[0].date) : null;

  // Only the newest load may set the history, so a slow answer for another client can't replace it.
  const loadCount = useRef(0);
  const loadHistory = useCallback(async (clientId: string) => {
    const load = ++loadCount.current;
    let loaded: AssessmentRecord[] | null = null;
    try {
      loaded = await listAssessments(clientId);
    } catch (err) {
      console.error("Error loading assessments:", err);
    }
    if (load === loadCount.current) setHistory({ clientId, records: loaded });
  }, []);

  useEffect(() => {
    if (hasClient) void loadHistory(selectedClientId);
  }, [hasClient, selectedClientId, loadHistory]);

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
  const photosFilled = PHOTO_POSES.filter(({ key }) => photos[key] || form.savedPhotos[key]).length;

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

  const { problems } = useMemo(() => toMeasurements(form), [form]);
  const errorFor = (field: string) => {
    const range = showProblems ? problems[field] : undefined;
    return range ? copy.useRange(range[0], range[1]) : undefined;
  };

  /** Puts another draft (or none) in place of a client's draft and photos; other clients' drafts stay. */
  const replaceDraft = (key: string, draft: ClientDraft | null) => {
    setShowProblems(false);
    setStore((s) => {
      const rest = Object.fromEntries(Object.entries(s.drafts).filter(([k]) => k !== key));
      return { ...s, drafts: draft ? { ...rest, [key]: draft } : rest };
    });
    setPhotosByClient((p) => {
      const rest = { ...p };
      delete rest[key];
      return rest;
    });
  };
  const clearForm = () => replaceDraft(draftKey, null);

  const save = async () => {
    if (saveStarted.current) return;
    if (!hasClient) {
      toast.error(copy.chooseClientFirst);
      return;
    }
    if (Object.keys(problems).length) {
      setShowProblems(true);
      toast.error("date" in problems ? copy.checkDate : copy.checkValues);
      return;
    }
    const clientId = selectedClientId;
    saveStarted.current = true;
    setSaving(true);
    try {
      await saveAssessment({ userId: clientId, draft: form, photos, author: { uid, role } });
      replaceDraft(clientId, null);
      toast.success(copy.saved);
      // Loaded before it shows: the old list may name photos that were just replaced.
      await loadHistory(clientId);
      setView("history");
    } catch (err) {
      console.error("Error saving assessment:", err);
      toast.error(err instanceof AssessmentConflict ? copy.saveConflict : copy.saveFailed);
    } finally {
      saveStarted.current = false;
      setSaving(false);
    }
  };

  const startEdit = (record: AssessmentRecord) => {
    replaceDraft(record.userId, toDraft(record));
    setView("form");
  };

  const removeRecord = async (record: AssessmentRecord) => {
    try {
      await deleteAssessment(record);
    } catch (err) {
      toast.error(copy.deleteFailed);
      throw err;
    }
    // A correction of a deleted assessment has nothing left to correct.
    if (store.drafts[record.userId]?.id === record.id) replaceDraft(record.userId, null);
    toast.success(copy.deleted);
    await loadHistory(record.userId);
  };

  const dayOf = (date: string) => {
    const d = parseLocalDate(date);
    return d ? formatDate(d, locale) : date;
  };
  const saveButton = (
    <Button onClick={() => void save()} disabled={saving || formIsEmpty}>
      {saving ? <Loader2 className="animate-spin" /> : <Save />}
      {saving ? copy.saving : form.editing ? copy.saveChanges : copy.save}
    </Button>
  );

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
              view === "form" && (
                <>
                  <Button variant="outline" onClick={() => setConfirmClear(true)} disabled={formIsEmpty || saving}>
                    <RotateCcw />
                    {form.editing ? copy.cancelEdit : copy.clearForm}
                  </Button>
                  {saveButton}
                </>
              )
            }
          />

          {/* Who and when */}
          <div
            inert={saving}
            className="mb-6 grid gap-4 rounded-xl border border-border bg-card p-5 shadow-sm md:grid-cols-[minmax(0,1fr)_14rem] lg:grid-cols-[minmax(0,1fr)_14rem_auto] lg:items-end xl:grid-cols-[minmax(0,28rem)_14rem_minmax(0,1fr)]"
          >
            <ClientPicker
              clients={clients}
              loading={loadingClients}
              selectedId={selectedInScope ? selectedClientId : ""}
              draftIds={draftClientIds}
              onSelect={selectClient}
            />
            {view === "form" ? (
              <AssessmentDateField value={form.assessmentDate} onChange={(assessmentDate) => updateForm({ assessmentDate })} />
            ) : (
              <div className="hidden md:block" />
            )}
            <div className="md:col-span-2 lg:col-span-1 lg:pb-2.5 lg:text-right">
              <p className="text-xs font-medium text-muted-foreground">{copy.lastAssessment}</p>
              <p className="mt-0.5 text-sm text-card-foreground">
                {!hasClient ? (
                  <span className="text-muted-foreground">—</span>
                ) : !loadedHistory ? (
                  <span className="text-muted-foreground">{copy.loading}</span>
                ) : !records ? (
                  <span className="text-muted-foreground">—</span>
                ) : lastAssessmentDate ? (
                  formatDate(lastAssessmentDate, locale)
                ) : (
                  <span className="text-muted-foreground">{copy.noneYet}</span>
                )}
              </p>
            </div>
          </div>

          <div role="tablist" inert={saving} aria-label={copy.title} className="mb-6 flex gap-6 border-b border-border">
            {(["form", "history"] as const).map((v) => (
              <button
                key={v}
                id={`tab-${v}`}
                type="button"
                role="tab"
                aria-selected={view === v}
                aria-controls="assessment-view"
                onClick={() => setView(v)}
                className={cn(
                  "-mb-px border-b-2 pb-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  view === v ? "border-action text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                {v === "form" ? (form.editing ? copy.tabEdit : copy.tabNew) : copy.tabHistory}
                {v === "history" && records && records.length > 0 && (
                  <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">{records.length}</span>
                )}
              </button>
            ))}
          </div>

          <div id="assessment-view" role="tabpanel" aria-labelledby={`tab-${view}`}>
          {view === "history" ? (
            records?.length ? (
              <AssessmentHistory
                records={records}
                onEdit={(r) => {
                  if (form.id === r.id) setView("form"); // already being corrected: keep what was typed
                  else if (formIsEmpty) startEdit(r);
                  else setToEdit(r);
                }}
                onDelete={setToDelete}
              />
            ) : (
              <div className="rounded-xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground shadow-sm">
                {!hasClient ? (
                  copy.historyNoClient
                ) : !loadedHistory ? (
                  copy.loading
                ) : records ? (
                  copy.historyEmpty
                ) : (
                  <div role="alert" className="flex flex-col items-center gap-3">
                    {copy.historyFailed}
                    <Button variant="outline" size="sm" onClick={() => void loadHistory(selectedClientId)}>
                      {copy.retry}
                    </Button>
                  </div>
                )}
              </div>
            )
          ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
            {/* Locked while saving, so nothing typed in between is lost when the form empties. */}
            <fieldset disabled={saving} className="min-w-0 space-y-6">
              {form.editing && (
                <p className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-5 py-3 text-sm text-card-foreground shadow-sm">
                  <Pencil className="size-4 shrink-0 text-muted-foreground" />
                  {copy.editingNote(dayOf(form.editing.date))}
                </p>
              )}
              <FormSection progressLabel={copy.progress} id="basics" title={copy.basics} description={copy.basicsHint} filled={basicsFilled} total={4}>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <SexToggle value={form.sex} onChange={(sex) => updateForm({ sex })} />
                  <MeasureField label={copy.age} unit={copy.yearsUnit} value={form.age} onChange={(age) => updateForm({ age })} error={errorFor("age")} placeholder="32" />
                  <MeasureField label={copy.height} unit="cm" value={form.height} onChange={(height) => updateForm({ height })} error={errorFor("height")} placeholder="175" />
                  <MeasureField label={copy.weight} unit="kg" value={form.weight} onChange={(weight) => updateForm({ weight })} error={errorFor("weight")} placeholder="72.5" />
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
                      error={errorFor(circumferenceField(key))}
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
                            error={errorFor(circumferenceField(row.left))}
                          />
                        </div>
                        <div role="cell">
                          <MeasureField
                            hideLabel
                            label={copy.sided(label, copy.right)}
                            unit="cm"
                            value={form.circumferences[row.right]}
                            onChange={setCircumference(row.right)}
                            error={errorFor(circumferenceField(row.right))}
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
                      error={errorFor(skinfoldField(site))}
                    />
                  ))}
                </div>
              </FormSection>

              <FormSection progressLabel={copy.progress} id="photos" title={copy.photos} description={copy.photosHint} filled={photosFilled} total={3}>
                <PhotoSlots
                  photos={photos}
                  saved={form.savedPhotos}
                  onChange={(pose, file) => {
                    updateForm({}); // keeps the draft, and so its id, even if photos are all there is
                    setPhotosByClient((p) => ({ ...p, [draftKey]: { ...(p[draftKey] ?? emptyPosePhotos()), [pose]: file } }));
                  }}
                  onRemoveSaved={(pose) =>
                    updateForm({ savedPhotos: Object.fromEntries(Object.entries(form.savedPhotos).filter(([k]) => k !== pose)) })
                  }
                />
              </FormSection>

              <FormSection id="observations" title={copy.observations} description={copy.observationsHint}>
                <textarea
                  aria-labelledby="observations-title"
                  rows={4}
                  maxLength={MAX_OBSERVATIONS}
                  value={form.observations}
                  onChange={(e) => updateForm({ observations: e.target.value })}
                  className="w-full resize-y rounded-lg border border-border bg-card px-3 py-2.5 text-sm text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </FormSection>

              <div className="flex justify-end">{saveButton}</div>
            </fieldset>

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
          )}
          </div>
        </div>
      </main>

      <ConfirmModal
        isOpen={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={clearForm}
        title={form.editing ? copy.cancelEditTitle : copy.clearTitle}
        message={form.editing ? copy.cancelEditMessage : selectedName ? copy.clearMessageFor(selectedName) : copy.clearMessage}
        confirmLabel={form.editing ? copy.cancelEdit : copy.clearForm}
        confirmLoadingLabel={copy.clearing}
        cancelLabel={copy.cancel}
      />
      <ConfirmModal
        isOpen={toEdit !== null}
        onClose={() => setToEdit(null)}
        onConfirm={() => {
          if (toEdit) startEdit(toEdit);
        }}
        title={copy.replaceDraftTitle}
        message={copy.replaceDraftMessage}
        confirmLabel={copy.replaceDraft}
        cancelLabel={copy.cancel}
      />
      <ConfirmModal
        isOpen={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (toDelete) await removeRecord(toDelete);
        }}
        title={copy.deleteTitle}
        message={toDelete ? copy.deleteMessage(dayOf(toDelete.date)) : ""}
        confirmLabel={copy.delete}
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
