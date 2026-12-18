export const requestCount = Number(process.env.RACE_CONCURRENCY ?? 20)

export function createRaceRequestTasks(sendRequest) {
  return Array.from({ length: requestCount }, (_, index) => sendRequest(index))
}
