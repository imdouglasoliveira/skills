# Estimation

Estimate only what changes a decision. A number that no choice depends on is noise. Every number carries a label
(`target`, `estimated`, `measured`, `assumed`), and every estimate shows its arithmetic.

## Formulas

| Quantity | Formula |
|---|---|
| writes per second | writes per day / 86,400 |
| reads per second | writes per second x read-to-write ratio |
| records kept | writes per day x days per year x years |
| storage, one copy | records kept x bytes per record |
| storage, all copies | storage one copy x replicas |
| ingress bandwidth | writes per second x bytes per record |
| egress bandwidth | reads per second x bytes per response |
| code length in base N | the smallest n where N^n is at least the records kept |

Use decimal units (1 TB is 10^12 bytes) and say so. Keep full precision through the whole chain and round only when
showing the final value: rounding early compounds, and a rounded intermediate can flip a conclusion.

## Peak over average

The formulas above give an average. Real load is lumpy, so a design that only meets the average fails at the busy hour.

- Use the **measured** peak ratio of a real system when one exists.
- With no measurement, the factor comes from the user, and the result is labeled `assumed`.
- This skill carries no default factor: sources disagree widely, and a made-up factor looks like a fact once it is in a
  table.

State the peak as "average x factor, factor `assumed` by the user" or "measured on a given date". If nobody gives a
factor, say that the peak is not computed.

## What the number does not include

A storage number is a floor. It leaves out:

- code, schema and operating system files;
- dates, keys and metadata kept per record;
- indexes;
- replicas, unless multiplied in explicitly;
- backups and their retention;
- growth beyond the stated years.

Write this next to the number, in the document, every time.

## Capacity limits

Do not write down how much one machine, database or queue "can handle". That figure comes from a measurement on your
workload or from the vendor page, read on a stated date, and it changes with the hardware and the access pattern.
Compare the estimated load with a limit that has a source and a date; if there is none, the next step is to measure.

## Using the calculator

`scripts/estimate.mjs` does exact arithmetic (no floating point) and prints the formula beside each result.

```
node scripts/estimate.mjs --writes-per-day <n> --read-write-ratio <n> --bytes-per-record <n> --years <n>
```

Optional: `--days-per-year`, `--replicas`, `--response-bytes`, `--alphabet <n>` for code length,
`--peak-factor <n>` with `--peak-source measured|assumed`, `--label <input>=<label>`, `--lang en|pt`, `--json`.

The output ends with the block of what the storage figure does not include and the list of assumptions with their
labels. Paste both into the document. Bad input exits with code 2 and one line saying what to fix.

## Availability

A target such as 99.9 % is met by the whole chain, not by each piece. Pieces that a request cannot do without multiply,
so three dependencies at 99.9 % in series give 99.7002 %, which misses 99.9 %. Copies of the same piece raise its number.

```
node scripts/estimate.mjs availability --component api=99.5x2 --component store=99.95 --target 99.9
```

`x2` means two copies in parallel. Optional: `--target`, `--period-days`, `--label <component>=<label>`, `--lang`,
`--json`. The output gives the total, the expected downtime and, with a target, the allowed downtime and whether the
total meets it. A missed target still exits with code 0: the calculator informs, and you decide.

- Leave out what the request survives without, and say why (a cache with a direct read behind it, for example).
- The parallel arithmetic assumes that copies fail independently. A shared region, deploy or credential breaks that
  assumption, and the real number is lower.
- A vendor's percentage is what the contract promises, not what you measured: label it, with its source and date.
- When the target is missed, the answers are to take a piece out of the chain, add a copy, or change the target.

## Worked example: URL shortener

Input: 100 million new URLs per day, 10 reads per write, 100 bytes per record, 10 years of 365 days. The result is
1,157.4 writes per second, 11,574.1 reads per second, 365,000,000,000 records and 36.5 TB for one copy. Base 62 needs
7 characters, because 62^6 is smaller than the record count. The full document built from these numbers is in
[url-shortener.md](../examples/url-shortener.md); open it to see the labels, the trigger on each decision and the note
that 36.5 TB leaves out code, dates, indexes and replicas.

Reading the result: the read rate is the number that shapes the design (a cache is worth considering), the storage is
modest for one copy and grows with replicas and indexes, and code length is a decision with its own revisit trigger.
