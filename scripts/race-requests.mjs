export const requestCount = 10

export function createRaceRequestTasks(sendRequest) {
  return Array.from({ length: requestCount }, (_, index) => sendRequest(index))
}
