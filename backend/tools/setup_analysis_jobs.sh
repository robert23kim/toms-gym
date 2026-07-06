#!/bin/bash
# One-time setup for Cloud Run Jobs analysis executions (plan Item 3, Task 3.5).
# Idempotent: re-running updates the jobs in place.
#
# Creates lifting-analyzer / bowling-analyzer from the SAME image digest the
# bowling-service Cloud Run *service* currently runs, so tasks mode and jobs
# mode analyze identically during cutover. Re-run after any bowling-service
# deploy you want the jobs to pick up.
#
# Resources deliberately match the service (8 CPU / 8 GiB / PLANK_POSE_WORKERS=8)
# rather than the plan's 2 CPU / 4 GiB: plank's heavy pose model takes ~8.8 min
# at 8 CPU — at 2 CPU it would blow the 20-min task timeout.
set -euo pipefail

PROJECT="toms-gym"
REGION="us-east1"
SA="toms-gym-service@${PROJECT}.iam.gserviceaccount.com"
BUCKET="jtr-lift-u-4ever-cool-bucket"

# Pin to the digest the live service runs.
REVISION=$(gcloud run services describe bowling-service --region="$REGION" \
  --project="$PROJECT" --format="value(status.latestReadyRevisionName)")
DIGEST=$(gcloud run revisions describe "$REVISION" --region="$REGION" \
  --project="$PROJECT" --format="value(status.imageDigest)")
echo "Pinning jobs to service image: $DIGEST (revision $REVISION)"

for JOB in lifting-analyzer bowling-analyzer; do
  if gcloud run jobs describe "$JOB" --region="$REGION" --project="$PROJECT" >/dev/null 2>&1; then
    VERB=update
  else
    VERB=create
  fi
  # command carries the full entrypoint: per-execution dispatch overrides
  # replace args wholesale (RunJobRequest ContainerOverride), so nothing
  # load-bearing may live in the base args.
  gcloud run jobs "$VERB" "$JOB" \
    --image="$DIGEST" \
    --region="$REGION" \
    --project="$PROJECT" \
    --command="python,-m,service.job_main" \
    --task-timeout=1200 \
    --max-retries=1 \
    --memory=8Gi \
    --cpu=8 \
    --service-account="$SA" \
    --set-env-vars="GCS_BUCKET_NAME=${BUCKET},PLANK_POSE_WORKERS=8"

  # Backend launches executions with container-arg overrides, which needs
  # run.jobs.runWithOverrides — carried by run.developer, NOT run.invoker
  # (invoker's run.jobs.run alone 403s; found live at the 2026-07-06 cutover).
  gcloud run jobs add-iam-policy-binding "$JOB" \
    --region="$REGION" --project="$PROJECT" \
    --member="serviceAccount:${SA}" \
    --role="roles/run.developer"
done

echo ""
echo "Done. Manual drill (mode can stay 'tasks'):"
echo "  gcloud run jobs execute lifting-analyzer --region=$REGION --project=$PROJECT \\"
echo "    --args='--kind,lifting,--result-id,<id>,--attempt-id,<attempt>,--video-url,<gcs-url>,--lift-type,plank,--callback,https://my-python-backend-quyiiugyoq-ue.a.run.app'"
