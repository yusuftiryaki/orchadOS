"use client";

import { useActionState, useState, useTransition } from "react";
import { registerRobotAction } from "@/app/operasyon/robotlar/actions";
import { FormError } from "@/components/operations/field";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { EMPTY_ROBOT_ACCOUNT } from "@/lib/robots/account";
import { RobotEnvBlock } from "./robot-env-block";
import styles from "./robot-account.module.css";

const T = opsRobotsText.register;

// "Robot kaydet": the robot-account Edge Function registers the robot and
// opens its account; the robot.env is then shown once in place of the form.
// "Başka bir robot kaydet" mounts a fresh form, dropping the account.
export function RobotRegisterForm({ models }: { models: { id: string; name: string }[] }) {
  const [round, setRound] = useState(0);
  return <RegisterRound key={round} models={models} onAnother={() => setRound((r) => r + 1)} />;
}

function RegisterRound({
  models,
  onAnother,
}: {
  models: { id: string; name: string }[];
  onAnother: () => void;
}) {
  const [state, formAction] = useActionState(registerRobotAction, EMPTY_ROBOT_ACCOUNT);
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");

  if (state.account) {
    return (
      <div className={styles.form}>
        <RobotEnvBlock account={state.account} notice={opsRobotsText.env.registered(name)} />
        <div className={styles.row}>
          <Button variant="secondary" onClick={onAnother}>
            {T.another}
          </Button>
        </div>
      </div>
    );
  }

  return (
    // Not a native form action: on an error React keeps what was typed.
    <form
      className={styles.form}
      data-testid="robot-register"
      aria-busy={pending || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setName(String(data.get("name") ?? "").trim());
        startTransition(() => formAction(data));
      }}
    >
      <fieldset className={styles.fieldset} disabled={pending}>
        <Field id="robot-name" label={T.name}>
          <Input name="name" required maxLength={80} />
        </Field>
        <Field id="robot-model" label={T.model}>
          <Select name="robot_model_id" required>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="robot-manufacturer" label={T.manufacturer}>
          <Input name="manufacturer" required maxLength={80} />
        </Field>
        <Field id="robot-serial" label={T.serialNumber}>
          <Input name="serial_number" required maxLength={80} />
        </Field>
        <FormError error={state.error} />
        <div className={styles.row}>
          <Button type="submit">{pending ? T.pending : T.submit}</Button>
        </div>
      </fieldset>
    </form>
  );
}
