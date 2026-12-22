use lobotomy_core::session::argmax;

#[test]
fn argmax_takes_first_of_ties() {
    assert_eq!(argmax(&[0.0, 3.0, 3.0, 1.0]), 1);
    assert_eq!(argmax(&[f32::NEG_INFINITY, -1.0]), 1);
}
