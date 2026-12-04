import Link from "next/link";
import { DemoNotice } from "@/components/demo/demo-notice";
import { demoSignupNext } from "@/components/demo/demo-shell";
import { DetailLayout, SummaryCard, workClass as w } from "@/components/portal-billing/workspace";
import layout from "@/components/portal/page.module.css";
import { ParamFields } from "@/components/services/param-fields";
import { RobotBadge } from "@/components/services/robot-badge";
import styles from "@/components/services/services.module.css";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Facts } from "@/components/ui/facts";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { requireSection } from "@/lib/auth/session";
import { formatDonum } from "@/lib/billing/money";
import { demoText } from "@/lib/i18n/messages/demo";
import { servicesText as S } from "@/lib/i18n/messages/services";
import { SERVICE_TERMS_VERSION } from "@/lib/legal/versions";
import { istanbulToday } from "@/lib/portal-billing/gardens";
import { findServiceOffer, fleetPlannerEnabled, listRobotOffers } from "@/lib/services/data";
import { dayMonthLocative, formatTl, vatPercent } from "@/lib/services/format";
import { offerCard, offerEstimate, serviceShortName } from "@/lib/services/offers";
import { minutesText, paramProblemText } from "@/lib/services/param-form";
import { EMPTY_SCHEMA, type ParamSchema } from "@/lib/services/params";
import { NOTE_MAX, SERVICE_WINDOWS, serviceErrorText } from "@/lib/services/requests";
import { defaultRobotOffer, type RobotOffer } from "@/lib/services/robots";
import { serviceHref } from "@/lib/services/urls";
import { createClient } from "@/lib/supabase/server";
import { requestServiceAction } from "../actions";

const F = S.form;

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// The request form (IP15, docs/MVP.md Module 6, "Akış"; H37): the garden,
// its area and where the area comes from, the estimate the request freezes
// (with its price list version) or, when the published price list has no
// price for the service, "Fiyat teklifle bildirilir" and no number; the preferred
// window, the robot that does the job ("Hangi robot yapsın?": one radio card
// per model of service_robot_offers, each with its own estimate; the default
// model is preselected and the summary shows its amounts), a note for hidden
// obstacles, and in season two separate required
// consents (ön bilgilendirme, ek sözleşme) plus the optional, unticked
// early-performance box of the addendum's section 10/3. Out of season the
// same form leaves a non-binding pre-request (addendum §11) without the
// consents. With the org's fleet planner on there is no robot choice (the
// planner picks the robot). ?parsel=<parcel>&hizmet=<service type>.
export default async function NewServiceRequestPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireSection("portal");
  const [query, supabase] = await Promise.all([searchParams, createClient()]);
  const parcelId = first(query.parsel) ?? "";
  const serviceTypeId = first(query.hizmet) ?? "";
  const [offer, allRobotOffers, planner] = await Promise.all([
    findServiceOffer(supabase, parcelId, serviceTypeId),
    listRobotOffers(supabase, parcelId, serviceTypeId),
    fleetPlannerEnabled(supabase, parcelId),
  ]);
  // Fleet planner on (design decision 2): the owner picks the service, the
  // planner the robot, so no model choice.
  const robotOffers = planner ? [] : allRobotOffers;
  const paramError =
    first(query.hata) === "params" && first(query.alan)
      ? paramProblemText(null, {
          field: first(query.alan) ?? "",
          code: first(query.neden) ?? "type",
        })
      : null;
  const error = serviceErrorText(first(query.hata));
  // A demo visitor sent the form (docs/demo-turu.md §11.5).
  const demoRefused = user.demo && first(query.hata) === "demo_read_only";
  const today = istanbulToday();

  if (!offer) {
    return (
      <main className={`${layout.page} ${layout.reading}`}>
        <PageHeader title={F.genericTitle} back={{ href: "/portal", label: S.list.emptyAction }} />
        {error && (
          <Alert tone="danger" role="alert">
            <p>{error}</p>
          </Alert>
        )}
        <EmptyState
          title={F.noOffer}
          action={
            <ButtonLink variant="secondary" href="/portal">
              {S.list.emptyAction}
            </ButtonLink>
          }
        />
      </main>
    );
  }

  const name = serviceShortName(offer);
  const inSeason = offer.in_season;
  const card = offerCard(offer, today);
  const back = { href: `/portal/parsel/${offer.parcel_id}`, label: F.back };
  const opens = dayMonthLocative(offer.season_start);
  // The summary shows the preselected model's amounts (the database's
  // default model, as service_offers prices it); with more than one model
  // each card names its own amount.
  const chosen =
    robotOffers.find((o) => o.robot.id === offer.robot_model_id) ?? defaultRobotOffer(robotOffers);
  const price = chosen ? chosen.estimate : offerEstimate(offer);
  // Multi-service fleet: the service's own fields; an hourly rental is priced
  // per hour (no area estimate) and asks for its day and hours.
  const schema = (offer.param_schema as unknown as ParamSchema | null) ?? EMPTY_SCHEMA;
  const hourly = offer.price_unit === "hour";
  const rental = offer.work_mode === "hourly_rental";
  const spraying = offer.service_code === "spraying";
  const fieldError = paramError
    ? paramProblemText(schema, {
        field: first(query.alan) ?? "",
        code: first(query.neden) ?? "type",
      })
    : null;

  return (
    <main className={layout.page} data-testid="service-request-form">
      <PageHeader
        title={inSeason ? F.title(name) : F.preTitle(name)}
        lead={inSeason ? F.lead : F.preLead(opens)}
        back={back}
      />
      {demoRefused ? (
        <DemoNotice text={demoText.closed.services} signupNext={demoSignupNext()} />
      ) : (
        (fieldError ?? error) && (
          <Alert tone="danger" role="alert" testId="service-request-error">
            <p>{fieldError ?? error}</p>
          </Alert>
        )
      )}
      {offer.state === "open" && offer.open_request_id && (
        <Alert tone="info" testId="service-request-open">
          <p>
            {F.openExists(offer.open_request_number ?? "")}{" "}
            <Link href={serviceHref.request(offer.open_request_id)}>{S.card.showRequest}</Link>
          </p>
        </Alert>
      )}
      {offer.state === "recommended" && card && card.lines.length > 1 && (
        <Alert tone="info">
          <p>{card.lines[0]}</p>
        </Alert>
      )}

      <DetailLayout
        aside={
          <SummaryCard id="service-summary" title={F.summaryTitle} testId="service-request-summary">
            <Facts
              rows={[
                [F.parcel, offer.parcel_name],
                [
                  F.area,
                  F.areaValue(
                    formatDonum(Number(offer.area_m2)),
                    S.areaSource[offer.area_source] ?? offer.area_source,
                  ),
                ],
                ...(price
                  ? ([
                      [F.pricePerDonum, F.pricePerDonumValue(formatTl(price.perDonum))],
                      [F.minimumFee, F.minimumFeeValue(formatTl(price.minimumFee))],
                    ] as [string, string][])
                  : []),
              ]}
            />
            {hourly ? (
              <div data-testid="service-request-hourly">
                {offer.price_per_donum_kurus !== null && offer.minimum_fee_kurus !== null ? (
                  <Facts
                    rows={[
                      [
                        S.params.hourly,
                        S.params.hourlyValue(formatTl(Number(offer.price_per_donum_kurus))),
                      ],
                      [F.minimumFee, F.minimumFeeValue(formatTl(Number(offer.minimum_fee_kurus)))],
                    ]}
                  />
                ) : (
                  <p className={styles.noPriceTitle}>{F.noPriceTitle}</p>
                )}
                {offer.rental_min_minutes !== null && offer.rental_step_minutes !== null && (
                  <p className={styles.hint}>
                    {S.params.hourlyNote(
                      minutesText(Number(offer.rental_min_minutes)),
                      minutesText(Number(offer.rental_step_minutes)),
                    )}
                  </p>
                )}
              </div>
            ) : price ? (
              <>
                <Facts
                  variant="summary"
                  testId="service-request-totals"
                  rows={[
                    [F.subtotal, formatTl(price.subtotal)],
                    [F.vat(vatPercent(price.vatRateBp)), formatTl(price.vat)],
                  ]}
                  total={[F.total, formatTl(price.total)]}
                />
                <p className={styles.hint}>
                  {inSeason ? F.frozenNote : F.preEstimateNote} {F.roundingNote}{" "}
                  <span data-testid="service-request-price-list">
                    {F.priceListNote(price.version)}
                  </span>
                </p>
              </>
            ) : (
              <div className={styles.noPrice} data-testid="service-request-no-price">
                <p className={styles.noPriceTitle}>{F.noPriceTitle}</p>
                <p className={styles.hint}>{inSeason ? F.noPriceNote : F.preNoPriceNote}</p>
              </div>
            )}
          </SummaryCard>
        }
      >
        {offer.state !== "open" && (
          <section
            className={w.formCard}
            data-testid="service-request-panel"
            aria-label={inSeason ? F.title(name) : F.preTitle(name)}
          >
            <form action={requestServiceAction}>
              <div className={`${w.formCardBody} ${styles.form}`}>
                <input type="hidden" name="parcel_id" value={offer.parcel_id} />
                <input type="hidden" name="service_type_id" value={offer.service_type_id} />
                {robotOffers.length > 0 && (
                  <RobotChoice offers={robotOffers} chosenId={chosen?.robot.id ?? null} />
                )}
                {rental && (
                  <p className={styles.hint} data-testid="service-request-rental-note">
                    {S.params.rentalNote}
                  </p>
                )}
                {spraying && (
                  <p className={styles.hint} data-testid="service-request-spray-note">
                    {S.params.sprayNote}
                  </p>
                )}
                <ParamFields schema={schema} minDate={tomorrow(today)} />
                {rental ? (
                  <input type="hidden" name="window" value="flexible" />
                ) : (
                  <Field id="s-window" label={F.windowLabel} hint={F.windowHint}>
                    <Select name="window" defaultValue="flexible">
                      {SERVICE_WINDOWS.map((w) => (
                        <option key={w} value={w}>
                          {S.window[w]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field id="s-note" label={F.noteLabel} hint={F.noteHint} optional={F.optional}>
                  <Textarea name="note" rows={4} maxLength={NOTE_MAX} />
                </Field>

                {inSeason ? (
                  <>
                    <fieldset className={styles.checks} data-testid="service-request-terms">
                      <legend>{F.termsTitle}</legend>
                      <p className={styles.hint}>
                        {F.termsIntro}{" "}
                        <Link href="/bakim-hizmeti" target="_blank" rel="noopener">
                          {F.termsLink}
                        </Link>
                      </p>
                      <Checkbox
                        id="s-pre_information"
                        name="pre_information"
                        required
                        label={price ? F.preInformationCheck : F.preInformationCheckNoPrice}
                      />
                      <Checkbox
                        id="s-terms"
                        name="terms"
                        required
                        label={
                          <>
                            {F.termsCheck}{" "}
                            <span className={layout.muted}>
                              ({F.version(SERVICE_TERMS_VERSION)})
                            </span>
                          </>
                        }
                      />
                    </fieldset>
                    <fieldset className={styles.checks} data-testid="service-request-early">
                      <legend>{F.earlyTitle}</legend>
                      <Checkbox
                        id="s-early_performance"
                        name="early_performance"
                        label={F.earlyCheck}
                        hint={F.earlyHint}
                      />
                    </fieldset>
                  </>
                ) : (
                  <p className={styles.hint} data-testid="service-request-pre-note">
                    {F.preTermsNote}{" "}
                    <Link href="/bakim-hizmeti" target="_blank" rel="noopener">
                      {F.termsLink}
                    </Link>
                  </p>
                )}
              </div>
              {/* A demo visitor sees the real form; sending it writes nothing
                (requestServiceAction answers demo_read_only, shown above). */}
              <div className={w.formCardFooter}>
                <Button type="submit" data-testid="service-request-submit">
                  {inSeason ? F.submit : F.preSubmit}
                </Button>
              </div>
            </form>
          </section>
        )}
      </DetailLayout>
    </main>
  );
}

function tomorrow(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// "Hangi robot yapsın?": a real radio per model (name robot_model_id), the
// chosen one preselected, each card with the robot badge and its own price.
function RobotChoice({ offers, chosenId }: { offers: RobotOffer[]; chosenId: string | null }) {
  const several = offers.length > 1;
  return (
    <fieldset
      className={styles.robots}
      data-testid="service-request-robots"
      aria-describedby={several ? "s-robot-hint" : undefined}
    >
      <legend>{F.robotTitle}</legend>
      {several && (
        <p id="s-robot-hint" className={styles.hint}>
          {F.robotHint}
        </p>
      )}
      <div className={styles.robotOptions}>
        {offers.map((o) => {
          const id = `s-robot-${o.robot.code}`;
          return (
            <div key={o.robot.id} className={styles.robotOption} data-robot-code={o.robot.code}>
              <label htmlFor={id} className={styles.robotLabel}>
                <input
                  type="radio"
                  id={id}
                  name="robot_model_id"
                  value={o.robot.id}
                  defaultChecked={o.robot.id === chosenId}
                  required
                />
                <span className={styles.robotText}>
                  <span className={styles.robotName}>
                    {o.robot.name}
                    {several && o.isDefault && (
                      <>
                        {" "}
                        <span className={styles.recommended}>{F.robotDefault}</span>
                      </>
                    )}
                  </span>
                  <span className={styles.robotDesc}>{o.robot.shortDescription}</span>
                  <span className={styles.robotPrice} data-testid="service-robot-price">
                    {o.estimate ? F.robotPrice(formatTl(o.estimate.total)) : F.robotNoPrice}
                  </span>
                </span>
              </label>
              <div className={styles.robot}>
                <RobotBadge robot={o.robot} />
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
