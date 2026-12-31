# Train on your samples

## Purpose

Make a model that knows your sounds from the rounds you kept.

## Behavior

1. The page shows what each sound still needs. The amounts are those of parrot.py: 41 seconds of the sound itself, which
   is 2,500 of its windows and a tenth more to test with. For a lip pop that is about 300 pops. Each background needs 60
   seconds.
2. Training can begin when every background and at least one sound have enough.
3. It begins only when you ask, by voice or with the button, and sends only rounds that are kept.
4. The trainer is a program of your own, named in the settings. The page shows how it goes, and then how often the model
   was right for each sound.

## Example

Say "train on the samples", and later "sample status".

## Where it lives

- Backend: `backend/bun/samples/trainer.ts`, `backend/bun/samples/plan.ts`
- Frontend: `frontend/web/samples.ts`
- Tests: `backend/bun/test/samples.test.ts`, `e2e/samples.ts`
