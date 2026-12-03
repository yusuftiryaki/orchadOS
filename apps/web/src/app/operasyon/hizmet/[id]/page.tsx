import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import {
  cancelServiceAction,
  completeServiceAction,
  dispatchRobotAction,
  linkServicePhotoAction,
  recordServicePaymentAction,
  scheduleServiceAction,
  setServiceQuoteAction,
  unlinkServicePhotoAction,
  uploadServicePhotoAction,
  reviewPrescriptionAction,
} from "@/app/operasyon/hizmet/actions";
import { ActionForm } from "@/components/back-office/action-form";
import { jobRecordRows, serviceParamRows } from "@/components/services/job-sections";
import { Facts, day, money, when } from "@/components/back-office/parts";
import { Field, Notice } from "@/components/operations/field";
import { ServiceDateField } from "@/components/operations/service-date-field";
import ops from "@/components/operations/operations.module.css";
import { RobotLiveCard } from "@/components/robots/robot-live-card";
import { RobotMissionMap } from "@/components/robots/robot-mission-map";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { Split, Stack } from "@/components/ui/layout";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { statusTone } from "@/components/ui/status";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { bpToPercent } from "@/lib/back-office/validation";
import { formatKurus, formatDonum } from "@/lib/billing/money";
import { plannerEnabled, requestAssignment } from "@/lib/fleet-planner/data";
import { planHref, slotRange } from "@/lib/fleet-planner/view";
import { formatNumber } from "@/lib/i18n";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { opsServicesText } from "@/lib/i18n/messages/ops-services";
import { createMediaSigner } from "@/lib/media/signer";
import {
  getServiceRequest,
  linkableVisitAssets,
  type ServicePhoto,
} from "@/lib/operations/service-data";
import {
  PAYMENT_METHODS,
  PROOF_PHOTO_TYPES,
  DEFAULT_TREE_RADIUS_M,
  defaultPerformer,
  earliestServiceDate,
  readServiceNotice,
  serviceHref,
} from "@/lib/operations/services";
import { opsHref } from "@/lib/operations/urls";
import { addDays, todayIn } from "@/lib/operations/visits";
import {
  OPEN_MISSION_STATUSES,
  getRequestMission,
  getServiceCoverage,
  isStale,
  listDispatchRobots,
} from "@/lib/robots/data";
import { coveragePercent } from "@/lib/services/coverage";
import { getMultiServiceDetail } from "@/lib/services/job";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";
import { loadWorkDays } from "@/lib/workability/data";
import { serviceActivity } from "@/lib/workability/jobs";
import { CompleteChoice } from "../complete-choice";
import styles from "../service.module.css";

const S = opsServicesText;
const R = opsRobotsText;
const P = fleetPlannerText;
const NONE = "—";

// Kuruş → the TL value of an amount field ("9000,00").
const tl = (kurus: number | null) => (kurus == null ? "" : formatKurus(kurus).replace(/\s*₺$/, ""));

// One service request (IP15): what was asked and the frozen estimate, the
// proof photos, the history; the actions its status allows (schedule or move
// the day, link photos, close, cancel, record the payment).
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSection("operasyon");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const view = await getServiceRequest(supabase, id);
  if (!view) notFound();
  const { request: r, row, events, photos } = view;
  const scheduled = r.status === "scheduled";
  // A pre-request is not binding (H37): it is scheduled only once the owner
  // has turned it into a request in season.
  const schedulable = r.status === "requested" || scheduled;
  // IP20: the forecast of the job's days; undefined when the rule engine has no
  // activity for the service.
  const kind = r.service_type?.operation_kind;
  const activity = schedulable
    ? kind === "spraying" || kind === "tillage"
      ? kind
      : serviceActivity(kind)
    : null;
  // Robot bridge: robot services go to a robot (spec §5.8; multi-service:
  // spraying, tillage and the harvest helper too). Coverage is of area work.
  const mowing = ["mowing", "spraying", "tillage", "harvest"].includes(kind ?? "");
  const areaWork = kind === "mowing" || kind === "spraying";
  const [linkable, workDays, robotView, coverage, planner] = await Promise.all([
    scheduled ? linkableVisitAssets(supabase, r.parcel_id) : { visitDay: null, assets: [] },
    activity ? loadWorkDays(supabase, r.parcel_id, activity) : undefined,
    mowing ? getRequestMission(supabase, r.id) : null,
    // The coverage of the last done mission: shown here, and to the owner
    // when ops ticks the box on closing (spec §5.8).
    areaWork ? getServiceCoverage(supabase, r.id) : null,
    // Fleet planner: whether the org plans by itself, and the request's open
    // assignment (the manual path below stays as it is).
    plannerEnabled(supabase, r.org_id),
  ]);
  const assignment = planner && mowing ? await requestAssignment(supabase, r.id) : null;
  // Multi-service fleet: the request's own fields, prescription and job record.
  const multi = await getMultiServiceDetail(supabase, r.id);
  const currentRx = multi?.prescriptions.find((x) => x.id === multi.prescriptionId) ?? null;
  const rxUrl = currentRx
    ? (
        await supabase.storage
          .from("service-documents")
          .createSignedUrl(currentRx.document_path, 600)
      ).data?.signedUrl
    : null;
  const recordRows = multi ? jobRecordRows(multi.record) : [];
  const assignmentRobot = assignment?.robotId
    ? (await supabase.from("robot").select("name").eq("id", assignment.robotId).maybeSingle()).data
        ?.name
    : null;
  // Owner decision 7: the planner commits only a request with an amount.
  const quoteNeeded =
    planner &&
    r.status === "requested" &&
    r.estimate_total_kurus == null &&
    r.quote_total_kurus == null;
  const coveragePct =
    coverage?.ratio != null ? formatNumber(coveragePercent(coverage.ratio)) : null;
  const mission = robotView?.mission ?? null;
  // Sent to a robot only when scheduled and without an open mission.
  const dispatchable =
    scheduled && mowing && !(mission && OPEN_MISSION_STATUSES.includes(mission.status));
  const dispatchRobots = dispatchable
    ? await listDispatchRobots(supabase, {
        serviceTypeId: r.service_type_id,
        robotModelId: r.robot_model_id,
      })
    : [];
  const now = new Date();
  const urls = await createMediaSigner(supabase, { scope: user.id }).signUrls([
    ...photos.map((p) => p.uri),
    ...linkable.assets.map((a) => a.uri),
  ]);
  const today = todayIn(new Date());
  const earliest = earliestServiceDate(r, today);
  const notice = readServiceNotice(query);
  const open = r.status === "pre_request" || r.status === "requested" || scheduled;
  const before = photos.filter((p) => p.phase === "before");
  const after = photos.filter((p) => p.phase === "after");
  const proofReady = before.length > 0 && after.length > 0;
  // Null when the service had no published price at the request: ops enters
  // the amount (ops_schedule_service_request requires it then).
  const quoteMax = r.estimate_total_kurus;
  const estimated = quoteMax != null;
  // Who did the job: robot for mowing by default (the service is presented
  // to the owner as done by the robot); ops picks the field crew when it did.
  const performerDefault = defaultPerformer(r.service_type?.operation_kind);

  const record = (
    <>
      <Panel title={S.facts} testId="service-facts">
        <Facts
          rows={[
            [S.service, row.service_name],
            [
              S.robotModel,
              <span key="robot" data-testid="service-robot-model">
                {row.robot_model_name ?? S.noRobotModel}
              </span>,
            ],
            [
              S.parcelLabel,
              <span key="p">
                <Link href={opsHref.parcel(r.parcel_id)}>{row.parcel_name}</Link>
                {row.village && <span className={styles.sub}>{row.village}</span>}
              </span>,
            ],
            [S.requester, row.requester_name ?? S.noName],
            [
              S.phone,
              row.requester_phone ? (
                <a key="t" href={`tel:${row.requester_phone}`}>
                  {row.requester_phone}
                </a>
              ) : (
                S.noPhone
              ),
            ],
            [S.createdAt, when(r.created_at)],
            [S.season, String(r.season_year)],
            ...(multi ? serviceParamRows(multi) : []),
            [S.windowLabel, S.window[r.preferred_window] ?? r.preferred_window],
            [
              S.weedObserved,
              r.recommended_weed_height
                ? (S.weed[r.recommended_weed_height] ?? r.recommended_weed_height)
                : S.notRecommended,
            ],
            [S.earlyPerformance, r.early_performance_requested ? S.earlyYes : S.earlyNo],
            [S.termsVersion, r.terms_version],
            [S.customerNote, r.customer_note],
            [S.opsNote, row.ops_note],
            [S.scheduledDate, day(r.scheduled_date)],
            ...(r.completed_on
              ? ([[S.completedOn, day(r.completed_on)]] as [string, string][])
              : []),
            ...(r.status === "done" && row.performer
              ? ([
                  [
                    S.performerLabel,
                    <span key="performer" data-testid="service-performer">
                      {S.performer[row.performer] ?? row.performer}
                    </span>,
                  ],
                ] as [string, ReactNode][])
              : []),
            ...(r.cancelled_at
              ? ([
                  [S.cancelledAt, when(r.cancelled_at)],
                  [S.cancelledBy, S.actor[r.cancelled_by_role ?? ""] ?? NONE],
                  [S.cancelReason, r.cancel_reason ?? NONE],
                ] as [string, string][])
              : []),
            [
              S.payment,
              r.payment_received_on && r.payment_amount_kurus != null ? (
                <span key="pay" data-testid="service-payment">
                  {S.paymentValue(
                    money(r.payment_amount_kurus),
                    S.method[r.payment_method ?? ""] ?? NONE,
                    day(r.payment_received_on),
                  )}
                </span>
              ) : r.status === "done" ? (
                S.unpaid
              ) : (
                NONE
              ),
            ],
          ]}
        />
      </Panel>

      <Panel title={estimated ? S.estimateTitle : S.noEstimateTitle} testId="service-estimate">
        {!estimated && (
          <Alert tone="info" testId="service-no-estimate">
            <p>{S.noEstimateBody}</p>
          </Alert>
        )}
        <Facts
          rows={[
            [
              S.area,
              S.areaValue(
                formatNumber(r.area_m2, 2),
                formatDonum(r.area_m2).replace(/ dönüm$/, ""),
                S.areaSource[r.area_source] ?? r.area_source,
              ),
            ],
            ...((estimated
              ? [
                  [
                    S.priceListVersion,
                    <span key="v" data-testid="service-price-list-version">
                      {S.priceListVersionValue(r.price_list_version as number)}
                    </span>,
                  ],
                  [S.pricePerDonum, money(r.price_per_donum_kurus)],
                  [S.minimumFee, money(r.minimum_fee_kurus)],
                  [S.subtotal, money(r.estimate_subtotal_kurus)],
                  [S.vat(bpToPercent(r.vat_rate_bp ?? 0)), money(r.estimate_vat_kurus)],
                  [S.total, money(r.estimate_total_kurus)],
                ]
              : []) as [string, ReactNode][]),
            [S.quoteTotal, money(r.quote_total_kurus)],
          ]}
        />
      </Panel>

      {planner && mowing && open && (
        <Panel
          title={P.request.title}
          testId="service-plan-assignment"
          actions={<Link href={planHref.plan(r.org_id)}>{P.request.link}</Link>}
        >
          {assignment ? (
            <Facts
              rows={[
                [
                  P.request.day,
                  assignment.dayCount > 1
                    ? `${day(assignment.startDay)} (${P.reason.days(formatNumber(assignment.dayCount))})`
                    : day(assignment.startDay),
                ],
                [
                  P.request.time,
                  assignment.slots ? assignment.slots.map(slotRange).join(", ") : NONE,
                ],
                [P.request.robot, assignmentRobot ?? P.grid.noRobot],
                [
                  P.request.status,
                  <span key="status" className={styles.badges}>
                    <Badge tone={assignment.status === "proposed" ? "info" : "success"}>
                      {P.status[assignment.status] ?? assignment.status}
                    </Badge>
                    {assignment.locked && <Badge>{P.locked}</Badge>}
                  </span>,
                ],
              ]}
            />
          ) : (
            <p className={styles.hint}>{P.request.noneWaiting}</p>
          )}
        </Panel>
      )}

      {robotView && mission && (
        <Panel title={R.mission.title} testId="service-robot-mission">
          <RobotLiveCard
            key={mission.id}
            mission={mission}
            initialState={robotView.lastState}
            initialTrack={robotView.track}
            commands={robotView.commands}
            lastSeenAt={robotView.lastSeenAt}
          />
        </Panel>
      )}

      {coverage && (
        <Panel title={S.coverageTitle} description={S.coverageLead} testId="service-coverage">
          <Facts
            rows={[
              [
                S.coverageRatio,
                <span key="ratio" data-testid="service-coverage-ratio">
                  {coveragePct != null
                    ? S.coverageRatioValue(coveragePct)
                    : coverage.coverageRetryPending
                      ? S.coverageRetrying
                      : coverage.coverageFailed
                        ? S.coverageFailed
                        : S.coverageUnknown}
                </span>,
              ],
              ...(r.status === "done"
                ? [
                    [
                      S.coverageOwner,
                      <span key="owner" data-testid="service-coverage-owner">
                        {coverage.shownToOwner ? S.coverageShown : S.coverageNotShown}
                      </span>,
                    ] as [string, ReactNode],
                  ]
                : []),
              ...((coverage.ratio != null
                ? [
                    [S.coverageCovered, S.coverageArea(formatNumber(coverage.coveredAreaM2 ?? 0))],
                    [S.coverageMowable, S.coverageArea(formatNumber(coverage.mowableAreaM2 ?? 0))],
                  ]
                : []) as [string, string][]),
            ]}
          />
          {coverage.covered && (
            <RobotMissionMap
              site={coverage.site}
              coverage={coverage.covered}
              label={S.coverageMapLabel}
              height={280}
              testId="service-coverage-map"
            />
          )}
        </Panel>
      )}

      <Panel
        title={S.photosTitle}
        description={S.photosHint}
        testId="service-photos"
        actions={<Badge>{S.photosCount(before.length, after.length)}</Badge>}
      >
        {photos.length === 0 ? (
          <EmptyState compact headingLevel={3} title={S.noPhotos} />
        ) : (
          <ul className={styles.photos} data-testid="service-photo-list">
            {photos.map((p, i) => (
              <PhotoItem
                key={`${p.assetId}-${p.phase}`}
                requestId={r.id}
                photo={p}
                url={urls.get(p.uri) ?? null}
                n={i + 1}
                removable={scheduled}
              />
            ))}
          </ul>
        )}
        {!scheduled && open && <p className={styles.hint}>{S.photosOnlyScheduled}</p>}
        {scheduled && (
          <>
            <h3>{S.uploadTitle}</h3>
            <ActionForm action={uploadServicePhotoAction} testId="service-photo-upload">
              <input type="hidden" name="request_id" value={r.id} />
              <Field label={S.file} hint={S.fileHint}>
                <input
                  id="service-photo-file"
                  type="file"
                  name="file"
                  accept={PROOF_PHOTO_TYPES.join(",")}
                  required
                />
              </Field>
              <Field label={S.phaseLabel}>
                <Select id="service-photo-phase" name="phase" defaultValue="before">
                  <option value="before">{S.phase.before}</option>
                  <option value="after">{S.phase.after}</option>
                </Select>
              </Field>
              <div className={ops.actions}>
                <Button type="submit" variant="secondary">
                  {S.upload}
                </Button>
              </div>
            </ActionForm>

            <h3>{S.linkTitle}</h3>
            {linkable.assets.length === 0 ? (
              <p className={styles.hint}>{S.noLinkable}</p>
            ) : (
              <>
                <p className={styles.hint}>{S.linkHint(day(linkable.visitDay))}</p>
                <ul className={styles.photos} data-testid="service-linkable">
                  {linkable.assets.map((a, i) => {
                    const url = urls.get(a.uri) ?? null;
                    return (
                      <li key={a.id} className={styles.photo} data-asset-id={a.id}>
                        {url ? (
                          // Signed, short-lived storage URLs: not for next/image.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={url} alt={S.cropAlt(i + 1)} loading="lazy" />
                        ) : (
                          <span className={styles.placeholder}>{S.photoMissing}</span>
                        )}
                        <div className={styles.photoActions}>
                          {(["before", "after"] as const).map((phase) => (
                            <ActionForm key={phase} action={linkServicePhotoAction} inline>
                              <input type="hidden" name="request_id" value={r.id} />
                              <input type="hidden" name="asset_id" value={a.id} />
                              <input type="hidden" name="phase" value={phase} />
                              <Button type="submit" variant="quiet" size="sm">
                                {S.linkAs(S.phase[phase])}
                              </Button>
                            </ActionForm>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </Panel>

      {multi?.operationKind === "spraying" && (
        <Panel
          title={S.prescription.title}
          description={S.prescription.lead}
          testId="service-prescription"
        >
          {currentRx ? (
            <Stack>
              <Facts
                rows={[
                  [
                    S.prescription.title,
                    <Badge
                      key="s"
                      tone={
                        currentRx.status === "approved"
                          ? "success"
                          : currentRx.status === "rejected"
                            ? "danger"
                            : "info"
                      }
                    >
                      {currentRx.status}
                    </Badge>,
                  ],
                  [
                    S.prescription.product,
                    `${currentRx.product_name} (${currentRx.registration_no})`,
                  ],
                  [
                    S.prescription.dose,
                    `${currentRx.dose_per_donum} ${currentRx.dose_unit} / dönüm`,
                  ],
                  [S.prescription.water, `${currentRx.water_l_per_donum} L / dönüm`],
                  [S.prescription.target, currentRx.target_pest],
                  [S.prescription.phi, `${currentRx.phi_days} gün`],
                  [S.prescription.rei, `${currentRx.rei_hours} saat`],
                  [S.prescription.prescribedOn, day(currentRx.prescribed_on)],
                  [S.prescription.validDays, `${currentRx.valid_days} gün`],
                  ...(currentRx.reject_reason
                    ? ([[S.prescription.rejectReason, currentRx.reject_reason]] as [
                        string,
                        string,
                      ][])
                    : []),
                ]}
              />
              <p>
                {rxUrl ? (
                  <a
                    href={rxUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="service-prescription-document"
                  >
                    {S.prescription.document}
                  </a>
                ) : (
                  S.prescription.noDocument
                )}
              </p>
              {currentRx.status === "pending" && (
                <>
                  <ActionForm
                    action={reviewPrescriptionAction}
                    testId="service-prescription-approve"
                    inline
                  >
                    <input type="hidden" name="request_id" value={r.id} />
                    <input type="hidden" name="prescription_id" value={currentRx.id} />
                    <input type="hidden" name="decision" value="approve" />
                    <Button type="submit">{S.prescription.approve}</Button>
                  </ActionForm>
                  <ActionForm
                    action={reviewPrescriptionAction}
                    testId="service-prescription-reject"
                  >
                    <input type="hidden" name="request_id" value={r.id} />
                    <input type="hidden" name="prescription_id" value={currentRx.id} />
                    <input type="hidden" name="decision" value="reject" />
                    <Field label={S.prescription.reason}>
                      <textarea name="reason" rows={2} maxLength={500} required />
                    </Field>
                    <Button type="submit" variant="secondary">
                      {S.prescription.reject}
                    </Button>
                  </ActionForm>
                </>
              )}
            </Stack>
          ) : (
            <Notice>{S.prescription.none}</Notice>
          )}
        </Panel>
      )}

      {recordRows.length > 0 && (
        <Panel title={S.prescription.record} testId="service-job-record">
          <Facts rows={recordRows} />
        </Panel>
      )}

      <Panel plain title={S.historyTitle} testId="service-history">
        <Table>
          <thead>
            <tr>
              <th>{S.historyColumns.at}</th>
              <th>{S.historyColumns.from}</th>
              <th>{S.historyColumns.to}</th>
              <th>{S.historyColumns.by}</th>
              <th>{S.historyColumns.note}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td className={cell.nowrap}>{when(e.created_at)}</td>
                <td>{e.from_status ? (S.status[e.from_status] ?? e.from_status) : S.created}</td>
                <td>
                  <Badge tone={statusTone(e.to_status)}>
                    {S.status[e.to_status] ?? e.to_status}
                  </Badge>
                </td>
                <td>{S.actor[e.actor_role] ?? e.actor_role}</td>
                <td>{e.note ?? NONE}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Panel>
    </>
  );

  const actions = (
    <>
      {quoteNeeded && (
        <Panel title={P.request.quoteTitle} testId="service-plan-quote">
          <p className={styles.hint}>{P.request.quoteLead}</p>
          <ActionForm action={setServiceQuoteAction} testId="service-plan-quote-form">
            <input type="hidden" name="request_id" value={r.id} />
            <Field label={P.request.quoteLabel}>
              <input id="service-plan-quote" name="quote_total" inputMode="decimal" required />
            </Field>
            <div className={ops.actions}>
              <Button type="submit">{P.request.quoteSubmit}</Button>
            </div>
          </ActionForm>
        </Panel>
      )}
      {schedulable && (
        <Panel title={scheduled ? S.rescheduleTitle : S.scheduleTitle}>
          <p className={styles.hint}>{S.scheduleHint}</p>
          <p className={styles.hint} data-testid="service-earliest">
            {r.early_performance_requested && r.estimate_total_kurus !== null
              ? S.earlyAllowed
              : S.earliest(day(earliest))}
          </p>
          <ActionForm action={scheduleServiceAction} testId="service-schedule-form">
            <input type="hidden" name="request_id" value={r.id} />
            <ServiceDateField
              data={workDays}
              planned={scheduled ? r.scheduled_date : null}
              initial={
                r.scheduled_date && r.scheduled_date >= earliest ? r.scheduled_date : earliest
              }
              min={earliest}
              max={addDays(today, 365)}
            />
            {quoteMax != null ? (
              <Field label={S.amount} hint={S.amountHint(money(quoteMax))}>
                <input
                  id="service-quote-total"
                  name="quote_total"
                  inputMode="decimal"
                  defaultValue={tl(r.quote_total_kurus ?? quoteMax)}
                />
              </Field>
            ) : (
              // No published price at the request: the amount is entered by
              // hand (required until one is confirmed; then a new day keeps it).
              <Field
                label={S.manualAmount}
                hint={
                  r.quote_total_kurus != null
                    ? `${S.manualAmountHint} ${S.manualAmountKeep(money(r.quote_total_kurus))}`
                    : S.manualAmountHint
                }
              >
                <input
                  id="service-quote-total"
                  name="quote_total"
                  inputMode="decimal"
                  defaultValue={r.quote_total_kurus != null ? tl(r.quote_total_kurus) : ""}
                  required={r.quote_total_kurus == null}
                  data-manual-amount="true"
                />
              </Field>
            )}
            <Field label={S.note} optional>
              <textarea
                id="service-schedule-note"
                name="note"
                maxLength={1000}
                rows={2}
                defaultValue={row.ops_note ?? ""}
              />
            </Field>
            <div className={ops.actions}>
              <Button type="submit">{scheduled ? S.reschedule : S.schedule}</Button>
            </div>
          </ActionForm>
        </Panel>
      )}
      {dispatchable && (
        <Panel title={R.dispatch.title} testId="service-robot-dispatch">
          <p className={styles.hint}>{R.dispatch.lead}</p>
          {dispatchRobots.length === 0 ? (
            <p className={styles.hint} data-testid="service-robot-none">
              {R.dispatch.noRobots}
            </p>
          ) : (
            <ActionForm action={dispatchRobotAction} testId="service-robot-dispatch-form">
              <input type="hidden" name="request_id" value={r.id} />
              <Field label={R.dispatch.robot}>
                <Select id="service-robot" name="robot_id" required>
                  {dispatchRobots.map((robot) => (
                    <option key={robot.id} value={robot.id}>
                      {R.dispatch.robotOption(
                        robot.name,
                        robot.modelName,
                        isStale(robot.lastSeenAt, now)
                          ? R.noConnection
                          : robot.missionState
                            ? (R.missionState[robot.missionState] ?? robot.missionState)
                            : R.active,
                      )}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={R.dispatch.treeRadius} hint={R.dispatch.treeRadiusHint}>
                <input
                  id="service-robot-tree-radius"
                  name="tree_radius"
                  inputMode="decimal"
                  defaultValue={String(DEFAULT_TREE_RADIUS_M).replace(".", ",")}
                />
              </Field>
              <Field label={R.dispatch.angle} hint={R.dispatch.angleHint} optional>
                <input id="service-robot-angle" name="angle_deg" inputMode="decimal" />
              </Field>
              <div className={ops.actions}>
                <Button type="submit">{R.dispatch.submit}</Button>
              </div>
            </ActionForm>
          )}
        </Panel>
      )}
      {scheduled && (
        <Panel title={S.completeTitle}>
          <p className={styles.hint}>{S.completeHint}</p>
          {!proofReady && (
            <Alert tone="warning" testId="service-proof-hint">
              <p>{S.proofHint}</p>
            </Alert>
          )}
          <ActionForm action={completeServiceAction} testId="service-complete-form">
            <input type="hidden" name="request_id" value={r.id} />
            <Field label={S.doneOn}>
              <input
                id="service-done-on"
                type="date"
                name="done_on"
                max={today}
                defaultValue={today}
                required
              />
            </Field>
            <CompleteChoice
              defaultPerformer={performerDefault}
              coverage={
                coverage?.coverageId && coveragePct != null
                  ? { id: coverage.coverageId, percent: coveragePct }
                  : null
              }
            />
            <Field label={S.note} optional>
              <textarea id="service-complete-note" name="note" maxLength={1000} rows={2} />
            </Field>
            <div className={ops.actions}>
              <Button type="submit" variant={proofReady ? "primary" : "secondary"}>
                {S.complete}
              </Button>
            </div>
          </ActionForm>
        </Panel>
      )}
      {r.status === "done" && !r.payment_received_on && (
        <Panel title={S.paymentTitle}>
          <p className={styles.hint}>{S.paymentHint}</p>
          <ActionForm action={recordServicePaymentAction} testId="service-payment-form">
            <input type="hidden" name="request_id" value={r.id} />
            <Field label={S.paymentAmount}>
              <input
                id="service-payment-amount"
                name="amount"
                inputMode="decimal"
                defaultValue={tl(r.quote_total_kurus ?? r.estimate_total_kurus)}
                required
              />
            </Field>
            <Field label={S.paymentMethod}>
              <Select id="service-payment-method" name="method" defaultValue="cash">
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {S.method[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={S.receivedOn}>
              <input
                id="service-received-on"
                type="date"
                name="received_on"
                max={today}
                defaultValue={today}
                required
              />
            </Field>
            <div className={ops.actions}>
              <Button type="submit">{S.recordPayment}</Button>
            </div>
          </ActionForm>
        </Panel>
      )}
      {open && (
        <Panel title={S.cancelTitle}>
          <p className={styles.hint}>{S.cancelHint}</p>
          <ActionForm action={cancelServiceAction} testId="service-cancel-form">
            <input type="hidden" name="request_id" value={r.id} />
            <Field label={S.reason}>
              <textarea
                id="service-cancel-reason"
                name="reason"
                maxLength={500}
                rows={2}
                required
              />
            </Field>
            <div className={ops.actions}>
              <Button type="submit" variant="danger">
                {S.cancel}
              </Button>
            </div>
          </ActionForm>
        </Panel>
      )}
    </>
  );
  const hasActions = open || (r.status === "done" && !r.payment_received_on);

  return (
    <main className="page">
      <PageHeader
        title={S.detailTitle(r.number)}
        back={{ href: serviceHref.queue(), label: S.backToQueue }}
        meta={
          <span className={styles.badges}>
            <Badge tone={statusTone(r.status)} testId="service-status">
              {S.status[r.status] ?? r.status}
            </Badge>
            {!estimated && <Badge tone="warning">{S.noEstimate}</Badge>}
            {r.early_performance_requested && <Badge>{S.early}</Badge>}
            {r.payment_received_on && <Badge tone="success">{S.paid}</Badge>}
          </span>
        }
      />
      {notice && <Notice>{S.notices[notice]}</Notice>}
      {hasActions ? <Split aside={actions}>{record}</Split> : <Stack>{record}</Stack>}
    </main>
  );
}

function PhotoItem({
  requestId,
  photo,
  url,
  n,
  removable,
}: {
  requestId: string;
  photo: ServicePhoto;
  url: string | null;
  n: number;
  removable: boolean;
}) {
  const phase = S.phase[photo.phase];
  return (
    <li className={styles.photo} data-asset-id={photo.assetId} data-phase={photo.phase}>
      {url ? (
        // Signed, short-lived storage URLs: not for next/image.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={S.photoAlt(phase, n)} loading="lazy" />
      ) : (
        <span className={styles.placeholder}>{S.photoMissing}</span>
      )}
      <span className={styles.badges}>
        <Badge tone={photo.phase === "after" ? "success" : "info"}>{phase}</Badge>
      </span>
      {removable && (
        <ActionForm action={unlinkServicePhotoAction} inline>
          <input type="hidden" name="request_id" value={requestId} />
          <input type="hidden" name="asset_id" value={photo.assetId} />
          <input type="hidden" name="phase" value={photo.phase} />
          <Button type="submit" variant="quiet" size="sm">
            {S.unlink}
          </Button>
        </ActionForm>
      )}
    </li>
  );
}
