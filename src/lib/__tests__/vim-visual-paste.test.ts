/**
 * vim-visual-paste.test.ts — unit tests for the visual-mode paste that
 * closes the vim emulation's last pass-through gap (`p`/`P` over a
 * selection used to fall through to the editor).
 *
 * Driven through the REAL controller: a fake VimDoc records setText
 * calls, keys are fed with handleKey exactly like the host does, and
 * the assertions pin the four shape-matrix outcomes (charwise over
 * charwise, linewise register over a span, linewise selection, the
 * count repeat, and the register swap).
 */
import {describe, expect, it} from "vitest";
import {VimController, type VimDoc} from "@/lib/vim-mode";

function makeDoc(text: string): { doc: VimDoc; writes: string[] } {
    let current = text;
    const writes: string[] = [];
    const doc: VimDoc = {
        getText: () => current,
        setText: (next: string) => {
            writes.push(next);
            current = next;
        },
    };
    return {doc, writes};
}

/** Feed a key string through the public host API (no modifiers). */
function type(ctl: VimController, keys: string): void {
    for (const key of keys) {
        ctl.handleKey({key, ctrl: false});
    }
}

describe("vim visual-mode paste", () => {
    it("charwise register over a charwise selection replaces the span", () => {
        const {doc} = makeDoc("abcdef\nghijkl\n");
        const ctl = new VimController(doc);
        type(ctl, "j0l"); // cursor on 'g' (offset 7)
        type(ctl, "vll"); // select "ghi"
        type(ctl, "y"); // yank charwise "ghi"
        expect(doc.getText()).toBe("abcdef\nghijkl\n");
        type(ctl, "gg0ll"); // cursor on 'c' (offset 2)
        type(ctl, "vll"); // select "cde"
        type(ctl, "p");
        expect(doc.getText()).toBe("abhijf\nghijkl\n");
    });

    it("linewise register over a charwise selection splits the line (vim's viwp)", () => {
        const {doc} = makeDoc("abcdef\nsecond\n");
        const ctl = new VimController(doc);
        type(ctl, "jV" + "y"); // yank line 2 linewise ("second\n")
        type(ctl, "gg0l"); // cursor on 'b'
        type(ctl, "vll"); // select "bcd"
        type(ctl, "p"); // the span becomes the register's LINES
        expect(doc.getText()).toBe("asecond\nef\nsecond\n");
    });

    it("linewise selection is replaced by the register's lines", () => {
        const {doc} = makeDoc("one\ntwo\nthree\n");
        const ctl = new VimController(doc);
        type(ctl, "V" + "y"); // yank line 1 linewise ("one\n")
        type(ctl, "jV"); // linewise-select line 2 ("two\n")
        type(ctl, "p");
        expect(doc.getText()).toBe("one\none\nthree\n");
    });

    it("the register swap leaves the replaced text in the unnamed register", () => {
        const {doc} = makeDoc("aaaa\nbbbb\ncccc\n");
        const ctl = new VimController(doc);
        type(ctl, "V" + "y"); // register holds "aaaa\n"
        type(ctl, "jV" + "p"); // replaces "bbbb\n" with "aaaa\n"
        expect(doc.getText()).toBe("aaaa\naaaa\ncccc\n");
        // Paste again over line 3 — the register now holds the replaced "bbbb\n".
        type(ctl, "jV" + "p");
        expect(doc.getText()).toBe("aaaa\naaaa\nbbbb\n");
    });

    it("a count before the visual paste repeats the payload", () => {
        const {doc} = makeDoc("xy\n..\n..\n");
        const ctl = new VimController(doc);
        type(ctl, "V" + "y"); // "xy\n"
        type(ctl, "jV2" + "p"); // the digit accumulates INSIDE visual mode
        expect(doc.getText()).toBe("xy\nxy\nxy\n..\n");
    });

    it("an empty register reports and changes nothing", () => {
        const {doc} = makeDoc("hello\n");
        const ctl = new VimController(doc);
        type(ctl, "vll" + "p"); // no yank yet — the unnamed register is empty
        expect(doc.getText()).toBe("hello\n");
        expect(ctl.getState().message).toBe("empty register");
        expect(ctl.getState().mode).toBe("normal"); // visual mode exited
    });
});
