"use client";

import { useState } from "react";
import { robotCloseMissionAction } from "@/app/operasyon/hizmet/actions";
import { ActionForm } from "@/components/back-office/action-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/field";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import styles from "./robot-live-card.module.css";

const C = opsRobotsText.mission.close;

// Ops' last resort when the robot does not answer (offline, broken, lost):
// "Görevi robotsuz kapat" closes the mission record without the robot
// (ops_close_robot_mission). A dialog first says what it does and does not
// do: the robot is not stopped; a running robot is stopped on site.
export function RobotCloseMission({ missionId }: { missionId: string }) {
  const [open, setOpen] = useState(false);
  const noteId = `robot-close-note-${missionId}`;
  return (
    <div className={styles.close} data-testid="robot-close-mission">
      <p className={styles.hint}>{C.hint}</p>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="robot-close-open"
      >
        {C.button}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={C.title}>
        <ActionForm action={robotCloseMissionAction} testId="robot-close-form">
          <input type="hidden" name="mission_id" value={missionId} />
          <p>{C.body}</p>
          <Alert tone="warning" testId="robot-close-warning">
            <p>{C.warning}</p>
          </Alert>
          <Field id={noteId} label={C.note} optional={C.optional} hint={C.noteHint}>
            <Textarea name="note" maxLength={500} rows={2} />
          </Field>
          <div className={styles.commands}>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              {C.cancel}
            </Button>
            <Button type="submit" variant="danger" data-testid="robot-close-confirm">
              {C.confirm}
            </Button>
          </div>
        </ActionForm>
      </Dialog>
    </div>
  );
}
