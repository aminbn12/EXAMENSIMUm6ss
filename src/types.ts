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
  groupId?: string;
  isPmr?: boolean;
}

export interface RoomLayout {
  id: string;
  name: string;
  seats: Seat[];
  blockNames?: Record<string, string>;
  blockOrder?: string[];
  showStage?: boolean;
}

export interface ExamGroup {
  id: string;
  name: string;
  color: string; // Hex color e.g. '#10b981'
}

export interface Student {
  id: string;
  lastName: string;
  firstName: string;
  code?: string;
  group?: string;
}

export interface ExamSessionInfo {
  title: string;
  date: string;
  time: string;
  duration: string;
  targetStudents: number;
  supervisorRatio: number;
  minSupervisors: number;
}

export type ProposalRoomSeats = boolean[] | Record<string, boolean>;

export interface SavedProposal {
  id: string;
  name: string;
  timestamp: string;
  roomData: Record<string, ProposalRoomSeats>; // roomId -> seatId map (or legacy boolean[])
  seatGroups?: Record<string, Record<string, string>>; // roomId -> seatId -> groupId
  seatPmr?: Record<string, Record<string, boolean>>; // roomId -> seatId -> isPmr
  groups?: ExamGroup[];
  sessionInfo?: Partial<ExamSessionInfo>;
}

export interface ChangeLogEntry {
  id: number;
  createdAt: string;
  action: string;
  details: string;
}

export interface SqliteDbStats {
  ready: boolean;
  sizeBytes: number;
  roomsCount: number;
  seatsCount: number;
  activeSeatsCount: number;
  proposalsCount: number;
  studentsCount: number;
  logsCount: number;
  lastSavedAt: string | null;
}
