import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSession, login, register, logout, readCsrfCookie } from "../features/auth/authApi";

const user = { id: 1, name: "Test listener", email: "listener@example.test" };
const credentials = { email: user.email, password: "test-password-123" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const empty = () => new Response(null, { status: 204 });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("document", { cookie: "XSRF-TOKEN=abc%2Fdef%3D; other=value" });
});
afterEach(() => vi.unstubAllGlobals());

describe("Session authentication API", () => {
  it("decodes only the exact CSRF cookie and rejects malformed values", () => {
    expect(readCsrfCookie("OTHER-XSRF-TOKEN=wrong; XSRF-TOKEN=a%2Bb%3D")).toBe("a+b=");
    expect(readCsrfCookie("XSRF-TOKEN=%ZZ")).toBeNull();
    expect(readCsrfCookie("other=foo")).toBeNull();
  });
  it("treats a 401 profile as guest", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 401));
    expect(await getSession()).toBeNull();
  });
  it("validates profile data without retaining unexpected fields", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { ...user, extra: "ignored" } }));
    expect(await getSession()).toEqual(user);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/me", expect.objectContaining({ credentials: "same-origin", cache: "no-store" }));
    fetchMock.mockResolvedValueOnce(json({ data: { id: 1 } }));
    await expect(getSession()).rejects.toMatchObject({ status: 502 });
  });
  it("bootstraps CSRF before login and sends decoded header", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({ data: user }));
    expect(await login(credentials)).toEqual(user);
    expect(fetchMock.mock.calls[0][0]).toBe("/sanctum/csrf-cookie");
    const [url, options] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/v1/auth/login");
    expect(options?.method).toBe("POST");
    expect(new Headers(options?.headers).get("X-XSRF-TOKEN")).toBe("abc/def=");
    expect(JSON.parse(String(options?.body))).toEqual(credentials);
    expect(options?.credentials).toBe("same-origin");
  });
  it("does not submit credentials when CSRF cookie is absent", async () => {
    vi.stubGlobal("document", { cookie: "" });
    fetchMock.mockResolvedValueOnce(empty());
    await expect(login(credentials)).rejects.toMatchObject({ status: 419 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("returns register field errors without retrying writes", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({ errors: { email: ["Taken"] } }, 422));
    await expect(register({ ...credentials, name: user.name, password_confirmation: credentials.password, public_profile: true })).rejects.toMatchObject({ status: 422, fields: { email: ["Taken"] } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does not treat a server failure as a guest session", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 503));
    await expect(getSession()).rejects.toMatchObject({ status: 503 });
  });
  it("logs out with CSRF and handles already expired sessions", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty());
    await expect(logout()).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[1][0]).toBe("/api/v1/auth/logout");
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({}, 401));
    await expect(logout()).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({}, 503));
    await expect(logout()).rejects.toMatchObject({ status: 503 });
  });
});
