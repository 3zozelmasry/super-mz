;; Integer kernels for the sound model (SIMD). Build: node scripts/build-kernels.mjs
(module
  (memory (export "memory") 1)

  ;; out[p][o] = clamp(round((x[p] . w[o] + b[o]) * m[o]) + zp).  x: int8 [P][I], w: int8 [O][I]; I is a multiple of 16.
  ;; b already contains the correction for the zero point of x.
  (func (export "dense") (param $x i32) (param $w i32) (param $b i32) (param $m i32) (param $out i32)
        (param $P i32) (param $I i32) (param $O i32) (param $zp i32) (param $lo i32) (param $hi i32)
    (local $p i32) (local $o i32) (local $i i32) (local $wp i32) (local $v i32) (local $a v128) (local $c v128) (local $acc v128)
    (loop $positions
      (local.set $o (i32.const 0))
      (local.set $wp (local.get $w))
      (loop $outputs
        (local.set $acc (v128.const i32x4 0 0 0 0))
        (local.set $i (i32.const 0))
        (loop $inputs
          (local.set $a (v128.load (i32.add (local.get $x) (local.get $i))))
          (local.set $c (v128.load (i32.add (local.get $wp) (local.get $i))))
          (local.set $acc (i32x4.add (local.get $acc) (i32x4.add
            (i32x4.dot_i16x8_s (i16x8.extend_low_i8x16_s (local.get $a)) (i16x8.extend_low_i8x16_s (local.get $c)))
            (i32x4.dot_i16x8_s (i16x8.extend_high_i8x16_s (local.get $a)) (i16x8.extend_high_i8x16_s (local.get $c))))))
          (br_if $inputs (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 16))) (local.get $I))))
        (local.set $v (i32.add
          (i32.add (i32x4.extract_lane 0 (local.get $acc)) (i32x4.extract_lane 1 (local.get $acc)))
          (i32.add (i32x4.extract_lane 2 (local.get $acc)) (i32x4.extract_lane 3 (local.get $acc)))))
        (local.set $v (i32.add (local.get $zp) (i32.trunc_sat_f64_s (f64.nearest (f64.mul
          (f64.convert_i32_s (i32.add (local.get $v) (i32.load (i32.add (local.get $b) (i32.shl (local.get $o) (i32.const 2))))))
          (f64.promote_f32 (f32.load (i32.add (local.get $m) (i32.shl (local.get $o) (i32.const 2))))))))))
        (if (i32.lt_s (local.get $v) (local.get $lo)) (then (local.set $v (local.get $lo))))
        (if (i32.gt_s (local.get $v) (local.get $hi)) (then (local.set $v (local.get $hi))))
        (i32.store8 (i32.add (local.get $out) (local.get $o)) (local.get $v))
        (local.set $wp (i32.add (local.get $wp) (local.get $I)))
        (br_if $outputs (i32.lt_u (local.tee $o (i32.add (local.get $o) (i32.const 1))) (local.get $O))))
      (local.set $x (i32.add (local.get $x) (local.get $I)))
      (local.set $out (i32.add (local.get $out) (local.get $O)))
      (br_if $positions (i32.lt_u (local.tee $p (i32.add (local.get $p) (i32.const 1))) (local.get $P)))))

  ;; 3x3 depthwise convolution. x: int8 [H][W][C], w: int8 [3][3][C]; C is a multiple of 8. Cells outside x count as zero.
  (func (export "depthwise") (param $x i32) (param $w i32) (param $b i32) (param $m i32) (param $out i32)
        (param $H i32) (param $W i32) (param $C i32) (param $stride i32) (param $pad i32) (param $OH i32) (param $OW i32)
        (param $zpi i32) (param $zpo i32) (param $lo i32) (param $hi i32)
    (local $oy i32) (local $ox i32) (local $c i32) (local $ky i32) (local $kx i32) (local $iy i32) (local $ix i32)
    (local $xv v128) (local $wv v128) (local $l v128) (local $h v128)
    (loop $rows
      (local.set $ox (i32.const 0))
      (loop $cols
        (local.set $c (i32.const 0))
        (loop $channels
          (local.set $l (v128.load (i32.add (local.get $b) (i32.shl (local.get $c) (i32.const 2)))))
          (local.set $h (v128.load offset=16 (i32.add (local.get $b) (i32.shl (local.get $c) (i32.const 2)))))
          (local.set $ky (i32.const 0))
          (loop $kr
            (local.set $iy (i32.add (i32.sub (i32.mul (local.get $oy) (local.get $stride)) (local.get $pad)) (local.get $ky)))
            (if (i32.lt_u (local.get $iy) (local.get $H)) (then
              (local.set $kx (i32.const 0))
              (loop $kc
                (local.set $ix (i32.add (i32.sub (i32.mul (local.get $ox) (local.get $stride)) (local.get $pad)) (local.get $kx)))
                (if (i32.lt_u (local.get $ix) (local.get $W)) (then
                  (local.set $xv (i16x8.sub
                    (v128.load8x8_s (i32.add (i32.add (local.get $x) (local.get $c))
                      (i32.mul (i32.add (i32.mul (local.get $iy) (local.get $W)) (local.get $ix)) (local.get $C))))
                    (i16x8.splat (local.get $zpi))))
                  (local.set $wv (v128.load8x8_s (i32.add (i32.add (local.get $w) (local.get $c))
                    (i32.mul (i32.add (i32.mul (local.get $ky) (i32.const 3)) (local.get $kx)) (local.get $C)))))
                  (local.set $l (i32x4.add (local.get $l) (i32x4.extmul_low_i16x8_s (local.get $xv) (local.get $wv))))
                  (local.set $h (i32x4.add (local.get $h) (i32x4.extmul_high_i16x8_s (local.get $xv) (local.get $wv))))))
                (br_if $kc (i32.lt_u (local.tee $kx (i32.add (local.get $kx) (i32.const 1))) (i32.const 3))))))
            (br_if $kr (i32.lt_u (local.tee $ky (i32.add (local.get $ky) (i32.const 1))) (i32.const 3))))
          (local.set $l (i32x4.add (i32x4.splat (local.get $zpo)) (i32x4.trunc_sat_f32x4_s (f32x4.nearest (f32x4.mul
            (f32x4.convert_i32x4_s (local.get $l)) (v128.load (i32.add (local.get $m) (i32.shl (local.get $c) (i32.const 2)))))))))
          (local.set $h (i32x4.add (i32x4.splat (local.get $zpo)) (i32x4.trunc_sat_f32x4_s (f32x4.nearest (f32x4.mul
            (f32x4.convert_i32x4_s (local.get $h)) (v128.load offset=16 (i32.add (local.get $m) (i32.shl (local.get $c) (i32.const 2)))))))))
          (local.set $l (i16x8.min_s (i16x8.max_s (i16x8.narrow_i32x4_s (local.get $l) (local.get $h)) (i16x8.splat (local.get $lo))) (i16x8.splat (local.get $hi))))
          (v128.store64_lane 0 (i32.add (local.get $out) (local.get $c)) (i8x16.narrow_i16x8_s (local.get $l) (local.get $l)))
          (br_if $channels (i32.lt_u (local.tee $c (i32.add (local.get $c) (i32.const 8))) (local.get $C))))
        (local.set $out (i32.add (local.get $out) (local.get $C)))
        (br_if $cols (i32.lt_u (local.tee $ox (i32.add (local.get $ox) (i32.const 1))) (local.get $OW))))
      (br_if $rows (i32.lt_u (local.tee $oy (i32.add (local.get $oy) (i32.const 1))) (local.get $OH))))))
