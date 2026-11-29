export type NodeId = string;

export interface MNode {
  id: NodeId;
  type: string;
  value?: number | string; // leaves only (number, symbol)
  children: MNode[];
}

// Format produced by speech_service/grammar.py
export type Legacy = number | string | [string, ...Legacy[]];