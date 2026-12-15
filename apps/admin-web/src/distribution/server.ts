import "server-only";
import {
  clientForRead,
  result,
  type ReadResult,
} from "../invitations/server-invitations";
import { logReadFailure } from "../server-read-log";
import {
  isDistributionList,
  isDistributionQueue,
  isDistributionSenders,
  isDistributionSummary,
  type DistributionList,
  type DistributionQueue,
  type DistributionSenders,
  type DistributionSummary,
} from "./contract";
import { DISTRIBUTION_PAGE_SIZE, type DistributionQuery } from "./query";

async function read<T>(
  name: string,
  request: Promise<{ data?: unknown; response: Response }>,
  guard: (value: unknown) => value is T,
): Promise<ReadResult<T>> {
  try {
    const { data, response } = await request;
    return result(response.status, data, guard);
  } catch (error) {
    logReadFailure(name, error);
    return { kind: "unavailable" };
  }
}

export async function getDistributionList(
  query: DistributionQuery,
): Promise<ReadResult<DistributionList>> {
  return read(
    "distributionList",
    clientForRead().then((client) =>
      client.GET("/api/admin/distribution", {
        params: { query: { ...query, pageSize: DISTRIBUTION_PAGE_SIZE } },
      }),
    ),
    isDistributionList,
  );
}

export async function getDistributionSummary(): Promise<
  ReadResult<DistributionSummary>
> {
  return read(
    "distributionSummary",
    clientForRead().then((client) =>
      client.GET("/api/admin/distribution/summary"),
    ),
    isDistributionSummary,
  );
}

export async function getDistributionSenders(): Promise<
  ReadResult<DistributionSenders>
> {
  return read(
    "distributionSenders",
    clientForRead().then((client) =>
      client.GET("/api/admin/distribution/senders"),
    ),
    isDistributionSenders,
  );
}

export async function getDistributionQueue(): Promise<
  ReadResult<DistributionQueue>
> {
  return read(
    "distributionQueue",
    clientForRead().then((client) =>
      client.GET("/api/admin/distribution/queue"),
    ),
    isDistributionQueue,
  );
}
