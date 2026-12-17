export async function handler() {
  return {
    statusCode: 501,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: "API function not implemented" }),
  };
}
