# 0005: podio becomes a component that yarpod composes

ADR 0003 used to say that yarpod runs podio as a command, as if for good.
That sentence is gone from it; this record says where podio is going.

## Context

podio is the owner's audio tool for this show. It cleans, levels,
transcribes and bleeps a take, records a voice-over and masters the final.
It was built as a command of its own, with conventions of its own: fixed
file names (`josh.*`, `ian.*`), results written beside the input, settings
found by folder, and a transcript kept only on request.

yarpod works around each of them. It prepares takes in a folder of links
under the names podio expects, which loses settings in `audio.toml` that
name another file or host. It asks for the intermediates to be kept. It
converts podio's times to the episode's clock. It cannot correct a misplaced
bleep, because the bleeps are in the prepared sound.

## Decision

podio is to be reshaped into a component that yarpod composes, instead of a
standalone command whose conventions its caller has to imitate. podio serves
this show first.

The shape of that interface is not decided, and none of it is built. Until
it is, yarpod runs `podio` as a command, as it does today.

## Alternatives rejected

- **Keep adapting yarpod to the command.** Each convention costs a
  workaround in `blood/src/ingest`, and two of them already lose something: the
  settings that do not carry into the prep folder, and the bleeps that
  cannot be corrected.

## Consequences

- New work in yarpod does not deepen its dependence on podio's file
  conventions.
- The prep folder of links, the request for kept intermediates and the
  clock conversion are workarounds to remove when the interface exists.
