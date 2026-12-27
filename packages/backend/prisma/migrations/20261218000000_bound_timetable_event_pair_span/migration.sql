-- An event must end by the last pair: a pair-7 class cannot span into a pair 8.
ALTER TABLE "TimetableEvent" DROP CONSTRAINT "TimetableEvent_pair_range";
ALTER TABLE "TimetableEvent" ADD CONSTRAINT "TimetableEvent_pair_range" CHECK ("pair" >= 1 AND "pairSpan" >= 1 AND "pair" + "pairSpan" - 1 <= 7);
