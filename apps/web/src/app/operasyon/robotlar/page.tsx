import { ActionForm } from "@/components/back-office/action-form";
import { Notice } from "@/components/operations/field";
import robotStyles from "@/components/robots/robot-account.module.css";
import { RobotRegisterForm } from "@/components/robots/robot-register-form";
import { RobotResetPassword } from "@/components/robots/robot-reset-password";
import ops from "@/components/operations/operations.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { listStations } from "@/lib/fleet-planner/data";
import { formatDateTime, formatNumber } from "@/lib/i18n";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { opsRobotsText as R } from "@/lib/i18n/messages/ops-robots";
import { opsOrgs } from "@/lib/operations/data";
import {
  isStale,
  listAttachmentModels,
  listMountedAttachments,
  listRobotModels,
  listRobots,
  type AttachmentModel,
  type MountedAttachment,
} from "@/lib/robots/data";
import { createClient } from "@/lib/supabase/server";
import {
  setRobotActiveAction,
  setRobotAttachmentAction,
  setRobotCurrentStationAction,
  setRobotHomeStationAction,
} from "./actions";

const H = fleetPlannerText.homeStation;
const A = R.attachment;

// Robots of the org: last state and connection, registering a robot (its
// account is opened by the robot-account Edge Function), a new password,
// switching a robot off or on, its home station (fleet planner). The robot's password never reaches this
// server-rendered page: the client components show it from the action's
// answer.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSection("operasyon");
  const params = await searchParams;
  const supabase = await createClient();
  const [robots, models, stations, attachmentModels, orgs] = await Promise.all([
    listRobots(supabase),
    listRobotModels(supabase),
    listStations(supabase, null),
    listAttachmentModels(supabase),
    opsOrgs(supabase, user.id),
  ]);
  const mounted = await listMountedAttachments(supabase, attachmentModels);
  // Only ops of the robot's org change its attachment (ops_set_robot_attachment).
  const opsOrgIds = new Set(orgs.map((o) => o.id));
  const bilgi = typeof params.bilgi === "string" ? params.bilgi : null;
  const notice = bilgi ? R.notices[bilgi] : undefined;
  const now = new Date();

  return (
    <main className="page">
      <PageHeader title={R.title} lead={R.lead} />
      {notice && <Notice>{notice}</Notice>}

      {robots.length === 0 ? (
        <EmptyState title={R.empty} />
      ) : (
        <Panel plain title={R.count(formatNumber(robots.length))} description={A.hint}>
          <Table data-testid="robots-table">
            <thead>
              <tr>
                <th>{R.columns.name}</th>
                <th>{R.columns.model}</th>
                <th>{R.columns.active}</th>
                <th>{R.columns.lastSeen}</th>
                <th>{R.columns.state}</th>
                <th>{H.column}</th>
                <th>{A.column}</th>
                <th>{R.columns.actions}</th>
              </tr>
            </thead>
            <tbody>
              {robots.map((r) => (
                <tr key={r.id} data-robot-id={r.id}>
                  <td className={cell.nowrap}>{r.name}</td>
                  <td>{r.modelName}</td>
                  <td>
                    <Badge tone={r.active ? "success" : "neutral"}>
                      {r.active ? R.active : R.passive}
                    </Badge>
                  </td>
                  <td className={cell.nowrap}>
                    {r.lastSeenAt ? formatDateTime(r.lastSeenAt) : R.neverSeen}{" "}
                    {isStale(r.lastSeenAt, now) && <Badge tone="warning">{R.noConnection}</Badge>}
                  </td>
                  <td>
                    {r.missionState ? (R.missionState[r.missionState] ?? r.missionState) : "—"}
                  </td>
                  <td>
                    <ActionForm action={setRobotHomeStationAction} inline>
                      <input type="hidden" name="robot_id" value={r.id} />
                      <div className={ops.cellForm}>
                        <Select
                          id={`home-station-${r.id}`}
                          name="station_id"
                          aria-label={H.label(r.name)}
                          defaultValue={r.homeStationId ?? ""}
                        >
                          <option value="">{H.none}</option>
                          {stations
                            .filter(
                              (s) => s.orgId === r.orgId && (s.active || s.id === r.homeStationId),
                            )
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.active
                                  ? s.name
                                  : `${s.name} (${fleetPlannerText.stations.passive})`}
                              </option>
                            ))}
                        </Select>
                        <Button type="submit" size="sm" variant="secondary">
                          {H.save}
                        </Button>
                      </div>
                    </ActionForm>
                    {r.transitFailed && (
                      <ActionForm action={setRobotCurrentStationAction} inline>
                        <input type="hidden" name="robot_id" value={r.id} />
                        <Badge tone="danger">{R.transitFailed.badge}</Badge>
                        <div className={ops.cellForm} title={R.transitFailed.hint}>
                          <Select
                            id={`current-station-${r.id}`}
                            name="station_id"
                            aria-label={R.transitFailed.label(r.name)}
                            defaultValue={r.homeStationId ?? ""}
                          >
                            {stations
                              .filter((s) => s.orgId === r.orgId && s.active)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                          </Select>
                          <Button type="submit" size="sm" variant="secondary">
                            {R.transitFailed.submit}
                          </Button>
                        </div>
                      </ActionForm>
                    )}
                  </td>
                  <td data-testid="robot-attachment">
                    <AttachmentCell
                      robotId={r.id}
                      robotName={r.name}
                      mounted={mounted.get(r.id) ?? null}
                      models={attachmentModels}
                      canChange={opsOrgIds.has(r.orgId)}
                    />
                  </td>
                  <td>
                    <div className={robotStyles.row}>
                      <ActionForm action={setRobotActiveAction} inline>
                        <input type="hidden" name="robot_id" value={r.id} />
                        <input type="hidden" name="active" value={String(!r.active)} />
                        <Button type="submit" size="sm" variant="secondary">
                          {r.active ? R.disable : R.enable}
                        </Button>
                      </ActionForm>
                      <RobotResetPassword robotId={r.id} name={r.name} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}

      <Panel title={R.register.title} description={R.register.lead}>
        <RobotRegisterForm models={models} />
      </Panel>
    </main>
  );
}

// The robot's mounted attachment and, for ops of its org, a form to mount
// another model or remove it.
function AttachmentCell({
  robotId,
  robotName,
  mounted,
  models,
  canChange,
}: {
  robotId: string;
  robotName: string;
  mounted: MountedAttachment | null;
  models: AttachmentModel[];
  canChange: boolean;
}) {
  const m = mounted?.model;
  const summary = m ? (
    <span>
      <strong>{m.name}</strong> (
      {[A.kind[m.kind] ?? m.kind, m.tankL !== null ? A.tank(formatNumber(m.tankL)) : null]
        .filter(Boolean)
        .join(", ")}
      )<span className={ops.hint}> · {A.mountedAt(formatDateTime(mounted.mountedAt))}</span>
    </span>
  ) : (
    <span className={ops.hint}>{A.none}</span>
  );
  if (!canChange) return summary;
  return (
    <>
      {summary}
      <ActionForm action={setRobotAttachmentAction} inline>
        <input type="hidden" name="robot_id" value={robotId} />
        <div className={ops.cellForm}>
          <Select
            id={`attachment-${robotId}`}
            name="attachment_model_id"
            aria-label={A.label(robotName)}
            defaultValue={m?.id ?? ""}
          >
            <option value="">{A.noneOption}</option>
            {models
              .filter((x) => x.active || x.id === m?.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({A.kind[x.kind] ?? x.kind})
                </option>
              ))}
          </Select>
          <Button type="submit" size="sm" variant="secondary">
            {A.save}
          </Button>
        </div>
      </ActionForm>
    </>
  );
}
