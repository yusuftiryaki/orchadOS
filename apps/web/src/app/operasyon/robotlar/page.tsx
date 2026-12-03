import { ActionForm } from "@/components/back-office/action-form";
import { Notice } from "@/components/operations/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { formatDateTime, formatNumber } from "@/lib/i18n";
import { opsRobotsText as R } from "@/lib/i18n/messages/ops-robots";
import { isStale, listRobotModels, listRobots } from "@/lib/robots/data";
import { createClient } from "@/lib/supabase/server";
import { setRobotActiveAction, registerRobotAction } from "./actions";

// Robots of the org: last state and connection, registration of a robot
// account, switching a robot off or on.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSection("operasyon");
  const params = await searchParams;
  const supabase = await createClient();
  const [robots, models] = await Promise.all([listRobots(supabase), listRobotModels(supabase)]);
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
        <Panel plain title={R.count(formatNumber(robots.length))}>
          <Table data-testid="robots-table">
            <thead>
              <tr>
                <th>{R.columns.name}</th>
                <th>{R.columns.model}</th>
                <th>{R.columns.active}</th>
                <th>{R.columns.lastSeen}</th>
                <th>{R.columns.state}</th>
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
                    <ActionForm action={setRobotActiveAction} inline>
                      <input type="hidden" name="robot_id" value={r.id} />
                      <input type="hidden" name="active" value={String(!r.active)} />
                      <Button type="submit" size="sm" variant="secondary">
                        {r.active ? R.disable : R.enable}
                      </Button>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}

      <Panel title={R.register.title} description={R.register.lead}>
        <ActionForm action={registerRobotAction} testId="robot-register">
          <Field id="robot-email" label={R.register.email}>
            <Input name="email" type="email" required />
          </Field>
          <Field id="robot-name" label={R.register.name}>
            <Input name="name" required maxLength={80} />
          </Field>
          <Field id="robot-model" label={R.register.model}>
            <Select name="robot_model_id" required>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="robot-manufacturer" label={R.register.manufacturer}>
            <Input name="manufacturer" required />
          </Field>
          <Field id="robot-serial" label={R.register.serialNumber}>
            <Input name="serial_number" required />
          </Field>
          <Button type="submit">{R.register.submit}</Button>
        </ActionForm>
      </Panel>
    </main>
  );
}
