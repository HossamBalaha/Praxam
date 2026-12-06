/**
 * tests for the pure-TS QR encoder.
 *
 * The reference matrices were generated with the `qrcode` Python
 * package (byte mode, forced version + mask — the spec is
 * deterministic, so any compliant encoder must agree bit-for-bit).
 * Regenerate with scripts/qr-gen-refs.py if needed.
 */
import {describe, expect, it} from "vitest";
import {type EccLevel, encodeQr, qrMaxTextLength, qrToSvg} from "@/lib/qr";

interface RefCase {
    text: string;
    level: EccLevel;
    mask: number;
    version: number;
    size: number;
    hex: string;
}

const REFS: RefCase[] = [
    {
        text: "HELLO",
        level: "M",
        mask: 0,
        version: 1,
        size: 21,
        hex: "fe73fc15906e88bb7465dbaaaec13507faafe00b00aa50954310819a3f5ac42676aa005a9bf85cf047b0bab73dd219aeaa2b04c52feab380",
    },
    {
        text: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        level: "H",
        mask: 2,
        version: 4,
        size: 33,
        hex: "fec44c3fc14416106eb205abb74cc9c5dba4e7caec140de107faaaaafe01913d003aef4ef3e62758013582e481d89a1c1ae7e6b7ed276056a0135827501daaa10dad4fe376d3bef7720130ba6f01de39d6dae6e8dee925ef37e0120be4d61d73bf4eaea29c67fa005df6453f8e892bd04a65f1eba8b74fa5d7dc7e9aea788a1904a69d0cfe6d95d300",
    },
    {
        text: "D".repeat(80),
        level: "L",
        mask: 0,
        version: 7,
        size: 45,
        hex: "fe06b4ee8bfc1100f220906ea4ad2b64bb7412281eb5dba33bfa5baec115ac468107faaaaaaaafe015c3122200ef8cafbbae26eca4008809b1eb9eaeeae7b219a04a446ff96fa8f08ba48a2a92d509988b3ebc8aac3d0ca221229bfbcfbbabbde78a08880aa397faceeafe5a8a93a48aa5fd6eff0fffbc66246d2c486ad2ebcbaae111c1122312bfdcafbbbfbe22a4e488859ad79b2eea8791e9bc4a7164b2ee48f0eb90522a12de0b1d2b1ebcbaf6ac0ea22382d6abcfbbbdbd214ae8887a8291faaeef7ef19ab0a4baa9b6eeff0efe80422c6d2c4bfab2abcbaaf054c1122112babcbfbbafbdd2a4e888092ea79deeeae70569a24a426fe8efb0f0bb80",
    },
    {
        text: "E".repeat(100),
        level: "L",
        mask: 3,
        version: 10,
        size: 57,
        hex: "fe883584dc733fc136af3281ac906ebff04fc8a5cbb752e656234e25dbadb88ff85592ec10502513ae1107faaaaaaaaaaafe00431545c47100f2c3957e81364ebaacbe625ceae333c8c81945f30c52b615c10c3ae9b5a3045861578c3d02b2aaaef8218f18b77df4f22c75aa3af1ce5ac3cedbe20d20a71d049a30c19e28e3df8683956c960d045d9c2f889e451c79273f35411a710401c9c4d9c2a6d0dcbc81e61d70e7f8cd5c90472812aab554ce137ec74ec5e676cea338f7ea813fdf32ff4f115cec43ae11e7ae45f2b578cacac43a9d1f82346b3ee7c0ff2293fe5a3f19712c1b60877cd64ef1c6a8ba021ad06e381104fad78cd0d67475b6f82f24528b0e24d32971a7617507ec44cc2afbd2dbf81311d709083b79ced472a898eb414e5337ec74cc646505ea31c687ab1369732871f7a80ea4bae1b402b89f37f78ce8894199c58823423a993c104a2945c3f21d9c1081adb803bf60fe7c70fa0062ac31f38e457f9678dacd60aa904cc23c4528b1aba0f287fa77dfddd4f47242af124aeb61379d70c51905b8ea2b2a9f69fec0e23d7ec99c00",
    },
    {
        text: "Multi-block Q level",
        level: "Q",
        mask: 7,
        version: 9,
        size: 53,
        hex: "fec0fae43c23fc135dae6d81906ea84041d3b4bb755e7702edd5dba4663faf8a2ec17e67c6e37107faaaaaaaaaafe01134b18ce800579bd2fbfbaf6ae02d2f2e1a9db0817b6393fa569b9ef6ef6e2a33f5083210f7eb26d2ce9140a331ac08d39ef4dee7846609ab4a646e3f1d6e0c7971c49ec008c007b2c64e01d8b95f4873513403720139ae1a59d524a670ba25d2dada0bb2aea82ea57a122a756403830f9bf9fb94efb14523b450e64466b2de2b88aeb39178771a485180fe922fa2a1fa400b56cd9b30cbcf2ce714bae9d1b092d7e2155abe45bf9004b37204fffbf1e04031a246fa648271d1c7a4678ce244ab198f5769a0eecf8f7b7c5d075d7d83d793cb3e8e1c9346b708c3f4c4e7b30ea32bc2b2a57f3f3789aafa2daf1ac081969eed7d112bbf1fc62cfc805105c72d1c6ffbfefeaf58ead05dd1f1d9ed1eba5238feff0ff5d6b47d0b49336e872091075feb05286b6ca4b86fe556bc9d464f00",
    },
    {
        // The 9L regression case — pins the corrected/extended RS tables.
        text: "v9-level-L regression payload — ISO table row was wrong",
        level: "L",
        mask: 4,
        version: 9,
        size: 53,
        hex: "fe8224f553a3fc1689bd11f3906ebae742ddb4bb75ad80bc57d5dba3e60fc8122ec1709b45eb3107faaaaaaaaaafe0017391add800ce282effd9717a0b3fc4167b6853f64dc804c80b60c8c5e80340fbafe487e2b9afac61de81bf63dbe984dc87d13d67978c5e4f3ff9c63f58786f6381c6d12ba8936f6ef9b21771f91273873a16ed8e12ff93fa1d46d3d623307a409c13fe3b2170a64a802c73a1ada47aefd82fff9e3fdb46ffc456934472a04dea02baaf11e8c7180351d1f9e48fe2b9fec4c1de11bf62db1a84d9e7d14f66a38c54471529dadf59887acfc4005123ea1317d9fdb21f64fc1683773946edbe252513f09d471378fb307e4093c08a7b2630a66c02bf73ab8d382227182e77bcf0d8697fc51257e8f7d94de254f9eac3c8c6b80375d120448fe2b9fe807fde45bf644bf9d4dea7d12b705e4c5153e119baa559f8efafe5d0a123aad1c3ee84b23770fe57054b3af6ed963fed93f59d463300",
    },
    {
        // The v14 case — pins the corrected/extended RS tables.
        text: "v14 extended tables reference payload — " + "d".repeat(316),
        level: "M",
        mask: 1,
        version: 14,
        size: 73,
        hex: "feffb74bbbb9f772bfc116d4ed99987331106eb4347ccccd79990bb74006412222344465dba7fb7fbbbbff771aec156d4c599947333107faaaaaaaaaaaaaaafe004e4f1999b1333800a36ed4feeeffddde129c00683a222714440a508291c93333c6664dbd1aaac19998473346836aed4f6eeee5ddc3c9692583a222704440a539b184b3333a6665dba17ff831b9843330683edf3aeaeeee5ddc3c96abc078aaef04440a528fb30ef773c6664d3b939c8285924333068bad679762ace5ddc38fe8b5a3060270444085c884f931333c6664dad91cec4999843330649fca54feeeefdddcfab45a954622244444c662ac0feb3336a6466bb110dff1999b13331187fdb45feeeefddddfcb29e55062220c40ca238bf1eef333462625bd99ebf9c99981333299727b02deeee5ddddcdc6bc65b62220c444a279ff16bf333466665bb69ebfa89998133329a5e7b02feeee5ddddcdd4bc65862221c444a279ff16af333466661bb68ebfa0999813332985e7b029eeee5dddcccb4fc65b62220c444a279df16af333466665fb68eafa0999813332b85fea12feeeefbfddfcb470e146222c5554467aaa57ab3336ae662bb714ad11999913331185fa836feeeffddddfcb8d0d17222290444d2798b4e63333586666bb725f569d99ac3331086b05bb0ceeff5dddb4b87c2a5fe2690444da79d7393b971586666f37b0fb2d8d1ac3331206e306b0feebf5dddb092e8f25e22294444da4bccd69d323586667fbb1fab6e999ac333120f614da86eef7ddddb49cc82b5222290444da75c25479333586666fa31cb84d999ac3231288a1ddafeeeffddd5fc804c67c622244844467fb1322b3332a6662b9044dab199991333318ba19dcfeeeffddddfddd3c447a222c4444262eb1b2973337666633f044da8219993333188fe99dc1aeef9dddcec80",
    },
    {
        // The v40 case — pins the corrected/extended RS tables.
        text: "https://praxam.app/#praxam=C" + "x".repeat(2870),
        level: "L",
        mask: 3,
        version: 40,
        size: 177,
        hex: "feb1875bda9f29b9ac1ac260d60d2be53e50a9f29a3fc106865cf5ac1adbca7ca913e53e49835837dac1af506eb0414b1635834af94f966a7ca7d8b06b066358358bb756654481f94f9260d60ce6b06b0029f29fbf94f9b5dbaeaeaef81f29ffac1ac0f8d60d6fe53e53f9f29f02ec11eebec6ec1ac44a7ce7c7e53e54435835c6c1ac1507faaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaafe00efbcb1dc1ac31a7c87d1e53e5113583591c1ac1800f2de9cffe27ca7feb07b1f835835ff94f95fa7ca7c4eb699c3a9ef4f941cd6096d706b0655f29f2454f94f28dc83c32c7a560d0de33e54c9f29f44c1ac1ded60d63363b8a0e48b5ac1957da7c9153e53dc58358031ac1aeea6bb12d2c09ca7d130eb077b58359814f94e5fca7ca84ecf674b28cf84f7168d600c6b06be329f2928f94f9f387ee74171561d66053e5397f29f2f21ac1ab360d60e81895d6bfe7ac9af8ca7ca4abe53e6a835836eac1ac35cdf68c29ad4a5cbc86b06acf83582ecf94f884a7caf325a2f18045b94fbaa0d60dbbb06b08e9f29ff394f944571b53821c80d603b3e53e20a9f299fac1ac680d60d5ece0ebb893dc1ac63a7ca7fce57e50735835b5c18c1831b2de1bf77a7ca07eb06b1a0318343794f95327c27c5fb699c069ed4f941cd60d6d704b0655f29f2454f94f28dc83e34c7ed60d05e53e54c9fa9f44c1ac1ded60d63363b860e48a1ac19d7ca7c9153e53dc58358033ac1aeea6bb3ad2c17ca7d5306b077b58359814f94e5f4a7ca84ecf476b280f94f6160d600c6b06be329f2928f94f9f387ee55971360d66053e5397f29f2f21ac1ab360d60e81895d63fe7ac1af8ca7ca4a3e53e6a835836eac1ac35cdfe8c09fcca7cbf86b06afd83582fcf94f8fca7ca7fa5c6f1b0c5b94f9c60d60dc6b06b0c69f29fc784f944572b53826a80d60ab3e53e6b29f29abac1ac2a1560d2acf1ebb891cc1ac11a7ca7f1e63e53135835b1c1ac1911bfde1bfffa7ca7feb06b0f83d835ff94f94fa7ca7dffb4d9c06a2d4f90c8d60d67f02b0681f29f2ed4f84f80dee3e34f5ed60959e53e5269b29f10c1ac1b4d61d65963b060e78a1ac3a07ca7cbb53e53e958358291ac1ac4a6af3a53717ca744706b06d358358d14f94ff7ca3cb2cea8476b140f54fa460d60a46b06b3729f2980f94f95b858e4d923362d634d3e53fdf29f2a61ac1ad960d6002189ddc3ee7ad1acd0a7ca603e53e5f8358344ac1ac9fcde30f0884cb7ca986906b6583583bcf94f92ca7ca2fa5c57270bd794f97e0f60d12b06b05a9f29f5b94f94ec63d3222cac0d60ef3f53e4b29f29cbac1ac020d60d344604b0860fc1ac16a78a7d6e53e532358359fc1ac1a91338e23fdea7ca72eb06f008358356794f949a7ca7df3b0e9f86a214f94c8d60c67f06b0681f29f2ed4f94f80cee5f9453ad60d59e53ed269f29f10c1ac1b4d60d6596bb169ebb91ac1a07ca70bb53e53e958358291ac1ac4adaeb952787ca7c4306b06d358358d14f94ff7ca7cb2cea884eb18cf94fa560d60a46b06b3729f2988f94f95b998a4f9e3760d63453e53fdf29f2a61ac1add60d6082129ddf30e4ac1acdca7ca603e53e5f8358346ac1ac1fc6e30f8955ca7ca986b06b6583583bcf94f92ca7ca69a4c5323065794f97e0d60d12b06b05a9f29f5b94f94ed63d12229ec0d60ef3e53c4b29f29cbac1ac020d60d34c202b2867fc1ac16a7ca5d6e53e532358359fc1ac1a911fc623ffea7ca7feb06a0f835835ff94f94fa7ca7dffbc75f86c614f9444d60d24706b0645f29f2c54f94fc4cea7e942bad60d6be55e56a9f29f2ac1ac1ead60d62b6d106de9191ac1917cb7c9153e53d158358111ac1af1acf8b952f87ca7dfb06307fb58359f94f94effca7cafce6384eb68ce94fcd60560706b06b5f29f2954f94f98f87ba4f912f70d65e73e53c9f29f2cc1ac1aed60d60b6162dd33ef0a41ad7ea7ca553e53e458358371ac1ac2acf230e8ab9c87cb316b06bb58358214f94f9fca7ca64a14c333105794d9164d60dc6b06b0329f29f8f94f143942e13837f40d68853e53e7f29f29a1ac1ac360d60d00d036b9852bc1a80ca7ca7e3e13e52835835aac1ac19c1939633862a7cc686b06b0d875834cf94f944a7ca7d279c35f859e14f94a0d60d6ab26b06e9f29f2394794f54fdf5e34242d60d33e53e5129729f7ac1ac180d20d66d751262ec9d1ac1ba7ca7c8e53e53f3583581c19c1af1a03fb857d47ca7deb06b060358359794f94f27da7cbfc86184e820cf94fcd60d60706b06b5f29f2974f94f98fe6d855992f60d65e53e53c9f29f2cc1ac1afd60d60b60e0fd437f0ac1ad7ca7ca553e53e458358371ac1ac2af9620e8cb9ca7cb306b06bb58358214f94f99ca7ca74a30032334d794f9160d60dc6b06b0329f29f8f94f94f958c3382ff40d60853e53e7f29f29a1ac1ac360d60d20d884b981abc1ac0ca7ca7e3e50e52835835aac1ac19c1fa1633a42a7ca686b06b0d835034cf94f944e7ca7d27dcb5f85b514f94a0d60d6ab06f06e9f29f2394e94f54f5f5e3425ad60d33e53e5129f69f7ac1ac180d60d66d753262ec951ac1ba7ca7c8e43e53f3583581c1ac1af1a2ffb85ffa7ca7dfb06b06fa58359f94f94fffca7cbfc84584ecc6cf98fc560d6044eb06b4729f2944f94e9c7aeb9d5baaf60f62a53e53ebd29f2aa1ac1aeb60d68aa0f1f54271cac0ad1ca7ca713e53e518358351ac1ac11c9fa1694fdca6caf84b06afd83583fcf94f8fca7ce7fa340263bd07d4f9822d60d2eb06b0a69f29f6794f94d15ac2f9e8b44d60f12e53e3529f29d5ac1ac7c0d60d4ad8b40982a3e1ac19a3ca7d9e53e50d3583590c1ac1a61fb96b52ceafca7d6b02b1f0358351f94f95627ca7c0fd8b439d1b14f9434d61d64306b067df29f2d14f94fbcf7f442a502d60d07e5365589f29f0ec1ac1cad60d6277502c2ff151ac19f7cabcb453e53d658358261ac1acba22fb83f787ca7c3b06b052b58358a94f94e0fca7cad482d9cf0adcf94f5960d62986b06bcb29f29bcf94f96bac99f47e6f60d62a53e5283f29f2b81ac1aa760d60fc0e2f642478ac1af1ca7ca2f3e53e60835834bac1ac10c9620ee415ca7cae86b06a9d83583c4f94f8d4a7ca7623402a2bc0794f9860d60d2eb06b0a69f29f6794f94d15ae299c8b40d60f53e53e3529f29d5ac1ac7c0d60d4ad8840992a3c1ac29a7ca7d9e53e50d3583590c1ac1a61fb16352cea7ca756b06b1f0358351f94f95627ca7c0fd83479d1b14f9434d60d64306b067df29f2d14f94fbcf7d542a502d60d47e5385589f29f0ec1ac1cad60d627753252ff151ac19f7ca6cb453e53d658358261ac1acba227f83f787ca7c3b06b872b58358a94f94e0fca7cad4825acf0addf94f5960de0986b06bcb29f29bcf94f967acb874fe6e60d62a51e5383f29f2b81ac1aa760d60fc0e1f24a4782c1af2c87ca6f3e53e60835834bac1ac10c9fa6e84fdea7caf87b06bfd83583fcf94f8fca7ca7fa3440a3744396f9c60960d46b06b0c69f29fc794f94455aa3190ab20de0ab3e53e2b29f29abac1ac6a0d60d6ad914499113c1ec11a7ca7d1a53e53135835b1c1ac2911ff97313ff27aa6feb06b0fc35834ff94f94fa7ca6dffd837781ff14f95dcd60d65506b0695f29f2854f14fe8f5b5826162d60c6de53e52c1f29f24c1ac1bed60d6537412b2fc341ac1257ca7ca153653ec58358331ad1adea22fa81fb9fca7e9306b06fb5a358014f94fdfcb7cb04825acec490f94fb160d60ec6a06b2329f29e8794f933aed834ba0960d60053e53fff31f2921ac1ad360d60880f3f042758ac1ac8ca7ca7e3e53e5a835835ebc1ac05c9621ec4d54a7ca486b06b2d835836cf94f90427ca6b23481a3724b94f96a0d60d76b06b04e9f29f3394f94855883590cd20d60db3e53e4329f29ffac1ac080d60d3ed9a4699183c1ac13a7ca7cde53e5373583585c1ac1b31fb973720e27ca7feb06b03035835b794f94b27ca7ddfd837781ffd4f94dcd60d61706b0695f29f2855f94fe8f5b5826164d60d6de53e52c9f29f24c1ac1bed60d6537412b2fc351ac1a57ca7ca152e53ec58358331ac1adea22fa81fb8fca7c9306b06fb48358014f94fdfca7cb04825acec492f943b160d60cc6306b2329f29e8f96f933aec034ba09e0d40053e53f7f09f2921ac1ad360c60880f37042758ec1bc8ca7ca7a3e53e5a835835eac12c05c9661ec4d52a7da4a6b06b4d835836cf94f904a78a6b234a1ab724990f9680d60d7ab06b04e9f29f3394f9685589b5d0cd38960da3e53e4129f29ffac1ac080d60cbed9ac6a918303ac13e7ca7cce53e5373583585c1ac1331ffc77f2fe674a7feb46b0f835835ff94f94fa7ca79ffdc535014754f94c4d70d64706b06c5f29f2c54f94fc4e6a9846aa2d60d6be5be56a9f29f2ac1ac1ead60d62b6519b2ff145ac1917c67cb153e53d158358311ac1ad1aafb2c1bf81ca7dfb06b27fb58359f94f94effca7cafce23aeef298f94f6560d40646b06bf729f2940f94f99bbec032b52f60d65453e439df29f2c61ac1ab960d60e21e04072769ec1af5ca7ce503e53e6f8358374ac1ac2fc1f69ac145aa7cb386b06ae5835823cf94f8aca7ca71a44e983484394f9ae0d60dd2b06b09a9f29f9b94f942d40995f07f40d60973e53e2b29f29abac1ac620d60d54cc9d6a92b281ac26a7ca7e6e53e50235835afc1ac199172df7769ec7ca6aeb06b18835834e794f951a7ca7c77b85f582df54f9408d60d6bf06b0641f29f22d4f94f40edbf846a42d60d39e53e3469f29f70c1ac1d4d60d639612fb1fc045ac1907ca7d8b53e53d958358191ac1af4a83d2c1ba81ca7dc306b0f5358359514f94ef7ca7caacf412eefa98f94f6560d68646b06bf729f29c0f94f99bbeda32b12f60d65453c539df29f2c61ac1af960d60e21a860f2769ec1afdca5ca503e53e6f8358374ac1ac2fc3769ac0cdaa7cb186a06ae5835823cf94f8aca7ca73a42e9834c23b4f9be0d20dd2b06b09a9f29f9b94f942d4891571f8405608f5e53e2b29f29abac1ac620d60d54dc116a9daa85ac26b7ca7e6e53e50235835afc1ac19911a9f47004c1ca6ae306b18835834e794f951a7ca7c778e5f7811954f8408560d6bf06b0641f29f22d4f94f40f9a7866232d61d39e53e5469f29f70c1ac1d4d60d6396227b2fc3c5ac9907ca7c8b5be53d958358191ac3af4a57f2d19fa1ca5dfb06b07fb78359f94f94effca74afc807edefc78f94fc560d60447b06b4729f2944f14f9c7bf8830aebf60d66a53e53ebea9f2ea1ac1aeb64d60aa104b042711ec1ad1ca7ca713e53e518358351ac1ac11cba29bc0ffaa7caf86b06bfd83583fcf94f9fcafca6fa5d65b34c6394f9d60d60d06b04b0f29f29f4794f94f9aeb35d18c40d60e53e53e1f29ea9c1ac1ac560d60d60905069933a81ac3ca7ca7d3e53e5183583598c1ac1ac1fe9f6768cc7ca706b06b158358354f94f95c27ca7ca600",
    },
];

function matrixToHex(modules: boolean[][]): string {
    const bits = modules.map((row) => row.map((b) => (b ? "1" : "0")).join("")).join("");
    let out = "";
    for (let i = 0; i < bits.length; i += 8) {
        out += parseInt(bits.slice(i, i + 8).padEnd(8, "0"), 2)
            .toString(16)
            .padStart(2, "0");
    }
    return out;
}

describe("encodeQr (pure-TS QR encoder)", () => {
    it.each(REFS)("matches the reference matrix for $text", (ref) => {
        const out = encodeQr(ref.text, {level: ref.level, mask: ref.mask, version: ref.version});
        expect(out.size).toBe(ref.size);
        expect(out.version).toBe(ref.version);
        expect(out.mask).toBe(ref.mask);
        expect(matrixToHex(out.modules)).toBe(ref.hex);
    });

    it("picks the smallest version that fits (auto)", () => {
        expect(encodeQr("HELLO").version).toBe(1);
        expect(encodeQr("A".repeat(30), {level: "H"}).version).toBe(4);
        expect(encodeQr("https://example.com/some/path?query=1&x=2", {level: "L"}).version).toBe(3);
        expect(encodeQr("The quick brown fox jumps over the lazy dog 0123456789", {level: "M"}).version).toBe(4);
    });

    it("encodes unicode text (byte mode, UTF-8)", () => {
        const out = encodeQr("Praxam — Σ rue du Québec 🐍", {level: "M"});
        expect(out.size).toBeGreaterThan(21);
        // Finder patterns survive in every corner.
        const corner = (ox: number, oy: number) => out.modules[oy + 2][ox + 3];
        expect(corner(0, 0)).toBe(true);
        expect(corner(out.size - 7, 0)).toBe(true);
        expect(corner(0, out.size - 7)).toBe(true);
        // The dark module is dark.
        expect(out.modules[out.size - 8][8]).toBe(true);
    });

    it("rejects text that cannot fit", () => {
        expect(() => encodeQr("x".repeat(500), {level: "H", version: 13})).toThrow(/fit/i);
        expect(() => encodeQr("HELLO", {version: 41})).toThrow(/1-40/);
        // The extended range really encodes: a 2,898-char ASCII URL pins the v40 matrix above.
        const v40 = encodeQr("https://praxam.app/#praxam=C" + "x".repeat(2870), {level: "L"});
        expect(v40.version).toBe(40);
        expect(v40.size).toBe(177);
    });

    it("auto mask stays within 0-7 and produces the same structure", () => {
        const out = encodeQr("auto-mask check");
        expect(out.mask).toBeGreaterThanOrEqual(0);
        expect(out.mask).toBeLessThanOrEqual(7);
        // Timing row alternates (col 8 dark, col 9 light … between finders).
        expect(out.modules[6][8]).toBe(true);
        expect(out.modules[6][9]).toBe(false);
        expect(out.modules[8][6]).toBe(true);
    });

    it("renders scannable-looking SVG output", () => {
        const svg = qrToSvg(encodeQr("svg"), {margin: 2, cellSize: 3});
        expect(svg).toMatch(/^<svg/);
        expect(svg).toContain("</svg>");
        expect(svg).toContain("M6,6h3v3h-3z"); // first dark module cell
    });

    it("reports the honest byte-mode ceilings for the extended range", () => {
        // Version 40 capacities derived from the spec tables (byte mode, ASCII).
        expect(qrMaxTextLength("L")).toBe(2953);
        expect(qrMaxTextLength("M")).toBe(2331);
        expect(qrMaxTextLength("Q")).toBe(1663);
        expect(qrMaxTextLength("H")).toBe(1273);
    });

    it("picks versions across the extended range (auto)", () => {
        // 195..232 codewords at level L used to be the broken v9 window.
        expect(encodeQr("D".repeat(195), {level: "L"}).version).toBe(9);
        expect(encodeQr("D".repeat(233), {level: "L"}).version).toBe(10);
        // Deep in the new range: v20+ only became reachable with the v1-40 tables.
        expect(encodeQr("https://praxam.app/#praxam=C" + "x".repeat(1000), {level: "L"}).version).toBe(23);
    });
});
