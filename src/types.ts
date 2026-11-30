/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Seat {
  id: string;
  row: number;
  col: number;
  isActive: boolean;
  blockId?: string;
  isHidden?: boolean;
}

export interface RoomLayout {
  id: string;
  name: string;
  seats: Seat[];
  blockNames?: Record<string, string>;
  blockOrder?: string[];
}

export type ProposalRoomSeats = boolean[] | Record<string, boolean>;

export interface SavedProposal {
  id: string;
  name: string;
  timestamp: string;
  roomData: Record<string, ProposalRoomSeats>; // roomId -> seatId map (or legacy boolean[])
}
