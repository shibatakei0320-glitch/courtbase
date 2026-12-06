import type { Hand, Stroke } from './types';

/** MediaPipe Pose Landmarker の 33 点の番号（左右は本人から見た左右） */
export const LM = {
  nose: 0,
  leftEyeInner: 1,
  leftEye: 2,
  leftEyeOuter: 3,
  rightEyeInner: 4,
  rightEye: 5,
  rightEyeOuter: 6,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftPinky: 17,
  rightPinky: 18,
  leftIndex: 19,
  rightIndex: 20,
  leftThumb: 21,
  rightThumb: 22,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32,
} as const;

export const NUM_LANDMARKS = 33;

export type SideJoints = {
  shoulder: number;
  elbow: number;
  wrist: number;
  pinky: number;
  index: number;
  thumb: number;
  hip: number;
  knee: number;
  ankle: number;
};

export function sideJoints(side: 'left' | 'right'): SideJoints {
  return side === 'left'
    ? {
        shoulder: LM.leftShoulder,
        elbow: LM.leftElbow,
        wrist: LM.leftWrist,
        pinky: LM.leftPinky,
        index: LM.leftIndex,
        thumb: LM.leftThumb,
        hip: LM.leftHip,
        knee: LM.leftKnee,
        ankle: LM.leftAnkle,
      }
    : {
        shoulder: LM.rightShoulder,
        elbow: LM.rightElbow,
        wrist: LM.rightWrist,
        pinky: LM.rightPinky,
        index: LM.rightIndex,
        thumb: LM.rightThumb,
        hip: LM.rightHip,
        knee: LM.rightKnee,
        ankle: LM.rightAnkle,
      };
}

const other = (h: Hand): Hand => (h === 'right' ? 'left' : 'right');

/** 前脚: サーブ・フォアは利き手の反対側、バックハンドは利き手側 */
export function frontLegSide(stroke: Stroke, hand: Hand): Hand {
  return stroke === 'backhand_one' || stroke === 'backhand_two' ? hand : other(hand);
}

/** 信頼度の計算に使う主要関節（肩・肘・手首・腰・膝・足首） */
export const KEY_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
