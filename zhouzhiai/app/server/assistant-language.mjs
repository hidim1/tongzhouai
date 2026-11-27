// Distinguish the imperative 别 from common words containing that character.
// This narrows only negation matching; source filenames and user text stay intact.
export const imperativeBie=String.raw`(?<![分识错])别`;
