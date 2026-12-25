import { act, renderHook } from "@testing-library/react";
import { isValidStellarAddress } from "@/lib/stellarAddress";
import { useRegistrationForm } from "./useRegistrationForm";

vi.mock("@/store/wallet", () => ({
  useWalletStore: (selector: (state: { address: string | null }) => unknown) => selector({ address: null }),
}));

const VALID_ADDRESS = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";

function flipLastChar(address: string): string {
  const last = address[address.length - 1];
  return address.slice(0, -1) + (last === "A" ? "B" : "A");
}

describe("isValidStellarAddress", () => {
  it("accepts a valid Stellar public key", () => {
    expect(isValidStellarAddress(VALID_ADDRESS)).toBe(true);
  });

  it("rejects a key with a flipped checksum character", () => {
    expect(isValidStellarAddress(flipLastChar(VALID_ADDRESS))).toBe(false);
  });
});

describe("useRegistrationForm", () => {
  it("rejects a whitespace-only address and shows the required error", () => {
    const { result } = renderHook(() => useRegistrationForm());

    act(() => {
      result.current.setAddress(" ");
      result.current.setBond("50");
    });
    let submission: ReturnType<typeof result.current.submit>;
    act(() => {
      submission = result.current.submit();
    });

    expect(submission!.ok).toBe(false);
    expect(result.current.addressError).toBe("solve.register.validation.invalidAddress");
  });

  it("validates and submits the trimmed address", () => {
    const { result } = renderHook(() => useRegistrationForm());

    act(() => {
      result.current.setAddress(` ${VALID_ADDRESS} `);
      result.current.setBond("50");
    });
    let submission: ReturnType<typeof result.current.submit>;
    act(() => {
      submission = result.current.submit();
    });

    expect(submission!).toEqual({ ok: true, address: VALID_ADDRESS, bond: "50" });
    expect(result.current.addressError).toBeNull();
  });

  it("rejects an invalid Stellar address on submit", () => {
    const { result } = renderHook(() => useRegistrationForm());

    act(() => {
      result.current.setAddress(flipLastChar(VALID_ADDRESS));
      result.current.setBond("50");
    });
    let submission: ReturnType<typeof result.current.submit>;
    act(() => {
      submission = result.current.submit();
    });

    expect(submission!.ok).toBe(false);
    expect(result.current.addressError).toBe("solve.register.validation.invalidAddress");
  });

  it('surfaces the underlying error message when submission fails', async () => {
    const onSubmit = jest.fn().mockRejectedValue(new Error('User declined'));
    const { result } = renderHook(() => useRegistrationForm(onSubmit));

    act(() => {
      result.current.setAddress(VALID_ADDRESS);
      result.current.setName('Solver');
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.submit();
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe('User declined');
  });

  it('falls back to the default message when the error has no message', async () => {
    const onSubmit = jest.fn().mockRejectedValue(new Error(''));
    const { result } = renderHook(() => useRegistrationForm(onSubmit));

    act(() => {
      result.current.setAddress(VALID_ADDRESS);
      result.current.setName('Solver');
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.submit();
    });

    expect(ok).toBe(false);
    expect(result.current.error).toBe('Registration failed');
  });
});
