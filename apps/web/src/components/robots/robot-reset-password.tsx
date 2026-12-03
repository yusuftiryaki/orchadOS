"use client";

import { useActionState, useState } from "react";
import { resetRobotPasswordAction } from "@/app/operasyon/robotlar/actions";
import { FormError } from "@/components/operations/field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { EMPTY_ROBOT_ACCOUNT } from "@/lib/robots/account";
import { RobotEnvBlock } from "./robot-env-block";
import styles from "./robot-account.module.css";

const T = opsRobotsText.reset;

// "Parolayı yenile" on a robot row: a dialog says what it does (every
// session of the robot ends, so a robot on a mission goes offline until the
// new robot.env is on it; a compromised robot is switched off first), then
// shows the new robot.env once. Closing the dialog drops it.
export function RobotResetPassword({ robotId, name }: { robotId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const close = () => {
    setOpen(false);
    setRound((r) => r + 1);
  };
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="robot-reset-open"
      >
        {T.button}
      </Button>
      <Dialog open={open} onClose={close} title={T.title(name)} closeLabel={T.close}>
        <ResetRound key={round} robotId={robotId} name={name} onClose={close} />
      </Dialog>
    </>
  );
}

function ResetRound({
  robotId,
  name,
  onClose,
}: {
  robotId: string;
  name: string;
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState(resetRobotPasswordAction, EMPTY_ROBOT_ACCOUNT);

  if (state.account) {
    return (
      <div className={styles.form}>
        <RobotEnvBlock account={state.account} notice={opsRobotsText.env.reset(name)} />
        <div className={styles.row}>
          <Button variant="secondary" onClick={onClose}>
            {T.close}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className={styles.form} data-testid="robot-reset-form">
      <input type="hidden" name="robot_id" value={robotId} />
      <p>{T.body}</p>
      <Alert tone="warning">
        <p>{T.warning}</p>
      </Alert>
      <FormError error={state.error} />
      <div className={styles.row}>
        <Button type="button" variant="secondary" onClick={onClose}>
          {T.cancel}
        </Button>
        <Button type="submit" variant="danger" disabled={pending} data-testid="robot-reset-confirm">
          {T.confirm}
        </Button>
      </div>
    </form>
  );
}
